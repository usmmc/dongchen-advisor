"""Anchor, retrieval, provider, image and API integration coverage."""
import asyncio
import base64
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from core import config, db, main, runtime_hooks
from memory import neuro_engine
from memory.associator import resolve_associations
from memory.context import build_memory_context
from memory.extractor import extract_core_anchor_updates
from memory.profile import get_profile
from modules import visual_scene, web_search
from voice import chat


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, 'PATH', tmp_path / 'test.db')
    monkeypatch.setattr(config, 'DATA_DIR', tmp_path)
    monkeypatch.setattr(config, 'ENV_PATH', tmp_path / '.env')
    monkeypatch.setattr(config, 'env', {})
    monkeypatch.setattr(config, '_source', lambda: tmp_path / '.env')
    runtime_hooks.clear()
    web_search._CACHE.clear()
    db.init()
    yield
    runtime_hooks.clear()


@pytest.mark.parametrize('verb', ['住在', '居住于', '居住在', '定居在', '生活在', '家在', '常住', '常驻', '现居'])
def test_residence_end_to_end(verb):
    neuro_engine.ingest_message_sync(f'我{verb}昆明市')
    assert get_profile()['city'] == '昆明'
    with db.connect() as con:
        assert con.execute("SELECT name FROM mem_entities WHERE name='昆明'").fetchone()
    context = build_memory_context('我要去曲靖', 'anchor')
    assert context['inferred_slots'] == {'origin': '昆明', 'destination': '曲靖'}
    assert context['rewritten_query'].startswith('从昆明到曲靖')
    assert context['needs_web_search']
    prompt = chat.build_messages('我要去曲靖', context)[0]['content']
    assert '严禁反问已知信息' in prompt
    scene = visual_scene.build_visual_scene('我要去曲靖', '建议高铁', 'route', context)
    assert (scene['kind'], scene['origin'], scene['destination']) == ('route_map', '昆明', '曲靖')
    assert neuro_engine.recall_by_entities(['昆明'])


def test_explicit_origin_and_preferences():
    profile = {'city': '昆明', 'taboos': ['花生'], 'dietary_preferences': ['清淡']}
    result = resolve_associations('从上海到曲靖怎么去', profile, [])
    assert result['inferred_slots'] == {'origin': '上海', 'destination': '曲靖'}
    dining = resolve_associations('查一下附近餐厅', profile, [])
    assert '花生' in dining['rewritten_query']
    assert len(dining['associations']) == 3
    assert not resolve_associations('你好', profile, [])['needs_web_search']
    assert not resolve_associations('帮我记住明天开会', profile, [])['needs_web_search']


def test_workplace_commute_and_backfill():
    assert extract_core_anchor_updates('公司位于南屏街')['workplace'] == '南屏街'
    neuro_engine.ingest_message_sync('在南屏街上班，平时坐地铁')
    assert get_profile()['notes']['commute'] == '坐地铁'
    neuro_engine.ingest_fact('居住于昆明')
    with db.connect() as con:
        con.execute("DELETE FROM user_profile WHERE key='city'")
        con.execute('DELETE FROM mem_entities')
    neuro_engine.sync_legacy_memories()
    assert get_profile()['city'] == '昆明'
    assert neuro_engine.recall_by_entities(['昆明'])


def test_search_providers_dedupe_extraction_cache(monkeypatch):
    config.env.update(BOCHA_API_KEY='test', SEARXNG_URL='http://localhost:8080')
    import trafilatura
    monkeypatch.setattr(trafilatura, 'extract', lambda html, **kwargs: '提取的正文')
    seen = []

    def handler(request):
        seen.append(request)
        if request.url.host == 'api.bochaai.com':
            assert json.loads(request.content)['summary'] is True
            return httpx.Response(200, json={'data': {'webPages': {'value': [{'name': '路线', 'url': 'https://example.com/a?utm_source=x', 'snippet': '高铁'}]}}})
        if request.url.host == 'localhost':
            return httpx.Response(200, json={'results': [{'title': '路线', 'url': 'https://example.com/a', 'content': '路线说明'}]})
        if request.url.host == 'example.com':
            return httpx.Response(200, text='<article>正文</article>')
        return httpx.Response(200, text='<li class="b_algo"><h2><a href="https://example.com/a">昆明到曲靖路线</a></h2><p>昆明到曲靖说明</p></li>')

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            first = await web_search.search_and_synthesize(['昆明到曲靖'], client=client)
            count = len(seen)
            second = await web_search.search_and_synthesize(['昆明到曲靖'], client=client)
            assert len(seen) == count
            assert second['cached']
            assert len(first['results']) == 1
            assert first['results'][0]['excerpt'] == '提取的正文'
            assert set(first['providers_used']) == {'bing', 'baidu', 'so360', 'bocha', 'searxng'}
            assert '[1]' in first['context_block']
            for key, (_, value) in list(web_search._CACHE.items()):
                web_search._CACHE[key] = (0, value)
            third = await web_search.search_and_synthesize(['昆明到曲靖'], client=client)
            assert not third['cached']
    asyncio.run(run())


def test_search_timeouts_and_captcha():
    async def run():
        def handler(request):
            raise httpx.ReadTimeout('timeout')
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            result = await web_search.search_and_synthesize(['测试'], client=client)
            assert not result['ok']
            assert result['results'] == []
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, text='安全验证 captcha'))) as client:
            assert not (await web_search.search_and_synthesize(['测试'], client=client))['ok']
    asyncio.run(run())


def test_domestic_search_parsers_and_relevance():
    so360 = '<ul><li class="res-list"><h3><a href="https://redirect.test/x" data-mdurl="https://real.test/train">昆明到曲靖高铁时刻表</a></h3><p>昆明到曲靖车次信息<script>广告噪声</script><style>隐藏文字</style></p></li></ul>'
    assert web_search._parse_results('so360', so360) == [{
        'title': '昆明到曲靖高铁时刻表', 'url': 'https://real.test/train',
        'snippet': '昆明到曲靖车次信息', 'provider': 'so360',
    }]
    bing = '<ol><li class="b_algo"><h2><a href="https://real.test/bing">昆明曲靖铁路</a></h2><p>列车时刻和票价</p></li><script><h2><a href="https://bad.test">坏内容</a></h2></script></ol>'
    assert web_search._parse_results('bing', bing)[0]['url'] == 'https://real.test/bing'
    baidu = '<div class="c-container"><h3><a href="https://top.baidu.com/item">热榜内容</a></h3><p>昆明曲靖</p></div><div class="c-container"><h3><a href="https://mgtv.com/ad">芒果TV</a></h3></div><div class="c-container"><h3><a href="https://real.test/rail">昆明到曲靖高铁查询</a></h3></div>'
    rows = web_search._parse_results('baidu', baidu)
    assert [row['url'] for row in rows] == ['https://real.test/rail']

    async def provider(client, name, query):
        return {
            'so360': [
                {'title': '通用旅游首页', 'url': 'https://generic.test', 'snippet': '旅游信息', 'provider': name},
                {'title': '昆明到曲靖高铁时刻表', 'url': 'https://rail.test', 'snippet': '昆明到曲靖车次', 'provider': name},
            ],
            'bing': [],
            'baidu': [],
        }[name]

    original = web_search._provider
    web_search._provider = provider
    config.env['WEB_SEARCH_ENABLED'] = 'true'
    try:
        result = asyncio.run(web_search.search_and_synthesize(['昆明到曲靖高铁'], fetch_pages=False))
    finally:
        web_search._provider = original
    assert [row['url'] for row in result['results']] == ['https://rail.test']
    assert web_search.status()['providers'] == ['so360', 'bing', 'baidu']


@pytest.mark.parametrize(('intent', 'text', 'kind'), [('route', '路线', 'route_map'), ('weather', '20度晴天', 'weather_scene'), ('timeline', '09:00吃饭。14:30散步', 'timeline'), ('shopping', '商品', 'comparison'), ('chat', '你好。很高兴见到你', 'constellation')])
def test_visual_intents(intent, text, kind):
    scene = visual_scene.build_visual_scene('测试', text, intent, {})
    assert scene['kind'] == kind
    assert 'associations' in scene and 'web_sources' in scene


def test_image_generation_and_api_cache(monkeypatch):
    config.env['VISUAL_IMAGE_API_KEY'] = 'test'
    image = b'\x89PNG\r\n\x1a\n' + b'test-data'
    count = []

    def handler(request):
        count.append(request)
        return httpx.Response(200, json={'data': [{'b64_json': base64.b64encode(image).decode()}]})

    original = visual_scene.generate_scene_image

    async def generate(prompt):
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await original(prompt, client=client)

    monkeypatch.setattr(visual_scene, 'generate_scene_image', generate)
    client = TestClient(main.app)
    first = client.post('/api/visual/generate', json={'prompt': '昆明风景'}).json()
    assert first['ok'] and not first['cached']
    assert client.post('/api/visual/generate', json={'prompt': '昆明风景'}).json()['cached']
    assert len(count) == 1
    assert client.get(first['image_url']).content == image
    assert client.get('/api/visual/cache/not-a-hash.png').status_code == 404
    assert client.get('/api/visual/cache/%2e%2e%2fsecret.png').status_code == 404


def test_settings_and_search_endpoints(monkeypatch):
    client = TestClient(main.app)
    body = {'bocha_api_key': 'secret-value', 'searxng_url': 'http://example.com', 'searxng_token': 'secret-token', 'visual_image_api_url': 'https://example.com/v1/images/generations', 'visual_image_api_key': 'image-secret', 'visual_image_model': 'gpt-image-2.6', 'web_search_enabled': False, 'visual_ai_image_enabled': True, 'visual_scene_enabled': True}
    response = client.patch('/api/settings', json=body)
    assert response.status_code == 200, response.text
    assert response.json()['bocha_api_key_hint'] != 'secret-value'
    assert response.json()['web_search_enabled'] is False
    assert client.get('/api/search/status').status_code == 200
    assert client.post('/api/search/query', json={'query': '测试'}).json()['ok'] is False
    assert client.patch('/api/settings', json={'visual_image_api_url': 'http://example.com'}).status_code == 422
    assert client.patch('/api/settings', json={f'clear_{k}': True for k in body if k in {'bocha_api_key', 'searxng_url', 'searxng_token', 'visual_image_api_key', 'visual_image_api_url', 'visual_image_model'}}).status_code == 200
    assert not config.env.get('BOCHA_API_KEY')


def test_chat_search_before_completion_and_route_cards(monkeypatch):
    neuro_engine.ingest_message_sync('我居住于昆明')
    config.env['MINIMAX_API_KEY'] = 'fake'
    events = []

    async def search(queries, **kwargs):
        events.append('search')
        assert queries[0].startswith('从昆明到曲靖')
        return {'ok': True, 'context_block': '实时来源[1]昆明到曲靖高铁', 'results': [{'title': '铁路', 'url': 'https://example.com', 'excerpt': '高铁票价待核实'}]}

    async def complete(messages, client=None):
        events.append('complete')
        assert '实时来源[1]' in messages[0]['content']
        assert '严禁反问已知信息' in messages[0]['content']
        return json.dumps({'reply_text': '先生，从昆明去曲靖建议高铁[1]。', 'voice_text': '先生，建议高铁。'}, ensure_ascii=False), {}

    async def enrich(*args, **kwargs):
        return {}

    monkeypatch.setattr(web_search, 'search_and_synthesize', search)
    monkeypatch.setattr(chat, 'complete', complete)
    monkeypatch.setattr(neuro_engine, 'enrich_message_async', enrich)
    result = TestClient(main.app).post('/api/chat', json={'message': '我要去曲靖', 'need_voice': False}).json()
    assert events == ['search', 'complete']
    assert result['visual_scene']['origin'] == '昆明'
    assert result['visual_scene']['destination'] == '曲靖'
    assert result['web_sources'][0]['title'] == '铁路'
    assert all('昆明' in c['reason'] and '曲靖' in c['reason'] for c in result['cards'])
    assert any(a['type'] == 'implicit_origin' for a in result['associations'])


def test_anchor_survives_retrieval_cutoff_and_retired_residence():
    neuro_engine.ingest_fact('我居住于昆明')
    for i in range(12):
        neuro_engine.ingest_fact(f'喜欢茶叶{i}', category='preference')
    context = build_memory_context('你好', 'many')
    assert any('昆明' in m['content'] for m in context['memories'])
    neuro_engine.ingest_fact('现居上海')
    context = build_memory_context('我要去曲靖', 'many')
    assert context['inferred_slots']['origin'] == '上海'
    assert not neuro_engine.recall_by_entities(['昆明'])


def test_schedule_and_weather_binding():
    result = resolve_associations('明天去曲靖天气如何', {'city': '昆明', 'routines': ['早起']}, [{'category': 'event', 'content': '明天上午体检'}])
    assert result['inferred_slots']['city'] == '曲靖'
    assert any(a['type'] == 'schedule_reminder' for a in result['associations'])


def test_unconfigured_image_and_search_validation():
    assert asyncio.run(visual_scene.generate_scene_image('风景'))['ok'] is False
    client = TestClient(main.app)
    assert client.post('/api/search/query', json={'queries': 'invalid'}).status_code == 422
    assert client.post('/api/visual/generate', json={'prompt': 42}).status_code == 422


def test_actual_trafilatura_and_total_budget(monkeypatch):
    body = '昆明到曲靖的出行应提前查询铁路时刻和票价，以官方公布信息为准。' * 20

    def handler(request):
        if request.url.host == 'example.com':
            return httpx.Response(200, text=f'<html><body><article><h1>交通攻略</h1><p>{body}</p></article></body></html>')
        return httpx.Response(200, text='<h2><a href="https://example.com/travel">交通攻略</a></h2><p>原始摘要</p>')

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            result = await web_search.search_and_synthesize(['交通攻略'], client=client)
            assert result['ok']
            assert '昆明到曲靖' in result['results'][0]['excerpt']
            assert len(result['results'][0]['excerpt']) <= 450
        web_search._CACHE.clear()

        async def slow_provider(*args):
            await asyncio.sleep(1)
            return []

        monkeypatch.setattr(web_search, '_provider', slow_provider)
        monkeypatch.setattr(web_search, 'BUDGET', 0.02)
        result = await web_search.search_and_synthesize(['超时预算'])
        assert not result['ok']
        assert result['latency_ms'] < 500
    asyncio.run(run())
