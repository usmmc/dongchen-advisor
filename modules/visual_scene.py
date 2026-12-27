"""Structured answer scenes and opt-in configured image generation."""
import asyncio
import base64
import hashlib
import os
import re
import tempfile
from urllib.parse import quote

import httpx

from core import config
from memory.temporal_parser import extract_timeline_items_from_text


def build_visual_scene(message: str, reply_text: str, intent: str, context: dict, cards: list | None = None, web_search: dict | None = None) -> dict:
    anchors, slots = context.get('core_anchors', {}), context.get('inferred_slots', {})
    sources = (web_search or {}).get('results', [])
    scene = {'kind': 'constellation', 'theme': 'life', 'associations': context.get('associations', []), 'web_sources': sources,
                 'centralLabel': message[:40], 'memoryNodes': [{'label': str(v), 'type': k} for k, v in anchors.items() if v] + [{'label': m.get('content', '')} for m in context.get('memories', [])[:6]],
                 'inferences': context.get('associations', []), 'webNodes': sources, 'takeaways': [s.strip(' -*\n')[:100] for s in re.split('[。！\n]', reply_text) if s.strip(' -*\n')][:3]}
    times = re.findall(r'(\d{1,2}[:：]\d{2}|上午|下午|晚上|早上|中午)\s*([^\n。；]{1,100})', reply_text)
    parsed_timeline = extract_timeline_items_from_text(reply_text)
    schedule_relevant = intent in {'timeline', 'schedule', 'reminder'} or bool(
        re.search(r'今天|明天|后天|这周|下周|日程|安排|待办|提醒|记住|事件', message)
    )
    if intent == 'route' or slots.get('destination'):
        origin, destination = slots.get('origin') or anchors.get('residence_city', ''), slots.get('destination', '')
        evidence = reply_text + ' '.join(r.get('excerpt', '') for r in sources)
        modes = []
        for mode in ('高铁', '自驾', '公交'):
            match = re.search(mode + r'[^。\n；]{0,90}', evidence)
            hint = match[0] if match else '时间和票价待实时核实'
            modes.append({'name': mode, 'label': mode, 'detail': hint, 'time': next(iter(re.findall(r'\d+(?:[-~—]\d+)?\s*(?:小时|分钟)', hint)), '待核实'), 'cost': next(iter(re.findall(r'\d+(?:[-~—]\d+)?\s*元', hint)), '待核实')})
        scene.update(kind='route_map', theme='route', origin=origin, destination=destination, modes=modes, waypoints=[v for v in (origin, destination) if v], mapUrl='https://surl.amap.com/?q=' + quote(f'{origin} 到 {destination}'))
    elif intent == 'weather' or re.search('天气|气温|穿衣|穿搭', message):
        temp = re.search(r'-?\d+\s*(?:[~—至到-]\s*-?\d+)?\s*(?:℃|°C|度)', reply_text)
        motif = next((v for k, v in [('雨', 'rain'), ('风', 'wind'), ('云', 'cloud'), ('晚', 'night')] if k in reply_text), 'sun')
        scene.update(kind='weather_scene', theme='weather', city=slots.get('city') or anchors.get('residence_city', ''), condition=motif, tempRange=temp[0] if temp else '待核实', motif=motif, tip=reply_text[:100])
    elif schedule_relevant or len(parsed_timeline) >= 2 or len(times) >= 2:
        schedule_items = (context.get('unified_schedule') or {}).get('items') or []
        if schedule_items and schedule_relevant:
            timeline = [{'time': item.get('time', '待定'), 'label': item.get('title', '')[:24],
                         'detail': f"[{item.get('source_label', '记忆')}] {item.get('title', '')}",
                         'date': item.get('date'), 'sort_minutes': item.get('sort_minutes', 9999)}
                        for item in schedule_items]
        elif parsed_timeline:
            timeline = [{'time': item['time_label'], 'label': item['title'][:24],
                         'detail': item['title'], 'date': item['event_date'],
                         'sort_minutes': item['sort_minutes']} for item in parsed_timeline]
        else:
            timeline = [{'time': t, 'label': s[:24], 'detail': s} for t, s in times]
        if not timeline:
            timeline = [{'time': '待定', 'label': message[:24], 'detail': reply_text[:100]}]
        scene.update(kind='timeline', theme='timeline', items=sorted(
            timeline, key=lambda item: (item.get('date') or '', item.get('sort_minutes', 9999))))
    elif intent == 'shopping' or (cards and any('price' in c for c in cards)):
        scene.update(kind='comparison', theme='compare', items=[{'name': c.get('name', '备选方案'), 'price': c.get('price', c.get('budget_hint', '待核实')), 'score': c.get('score'), 'pro': c.get('reason', ''), 'con': c.get('con', '请核实适用条件'), 'url': c.get('url', c.get('map_url', ''))} for c in cards or []])
    elif sources or intent in {'knowledge', 'memory'}:
        scene['theme'] = 'mind'
    if slots.get('destination') or re.search('风景|景点|公园|美食|吃|餐|菜肴|衣服|穿搭|画面|示意图|配图|画|看看长什么样', message):
        subject = slots.get('destination') or message[:80]
        scene['scenic_prompt'] = f'Cinematic illustration of {subject}, Tassel-Silver palette, soft silver light, realistic detail, elegant composition, no text'
    return scene


async def generate_scene_image(prompt: str, *, client: httpx.AsyncClient | None = None) -> dict:
    prompt = ' '.join(str(prompt).split())[:2000]
    model = config.env.get('VISUAL_IMAGE_MODEL') or 'gpt-image-2.6'
    key = config.env.get('VISUAL_IMAGE_API_KEY')
    if not prompt:
        return {'ok': False, 'reason': 'empty_prompt'}
    if not config.enabled('VISUAL_AI_IMAGE') or not key:
        return {'ok': False, 'reason': 'unconfigured_or_disabled'}
    digest = hashlib.sha256(prompt.encode()).hexdigest()
    directory = config.DATA_DIR / 'visual_cache'
    path = directory / f'{digest}.png'
    result = {'ok': True, 'cached': path.is_file(), 'image_url': f'/api/visual/cache/{digest}.png', 'model': model}
    if result['cached']:
        return result
    own = client is None
    client = client or httpx.AsyncClient()
    try:
        response = await client.post(config.env.get('VISUAL_IMAGE_API_URL') or 'https://api.tken.lol/v1/images/generations', headers={'Authorization': f'Bearer {key}'}, json={'model': model, 'prompt': prompt, 'n': 1}, timeout=45)
        data = response.raise_for_status().json()['data'][0]
        if data.get('b64_json'):
            image = base64.b64decode(data['b64_json'], validate=True)
        else:
            image_response = await client.get(data['url'], timeout=20)
            image = image_response.raise_for_status().content
        if not image.startswith(b'\x89PNG\r\n\x1a\n'):
            return {'ok': False, 'reason': 'invalid_png'}
        await asyncio.to_thread(_save_image, directory, path, image)
        return result
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError, OSError):
        return {'ok': False, 'reason': 'generation_failed'}
    finally:
        if own:
            await client.aclose()


def _save_image(directory, path, image):
    directory.mkdir(parents=True, exist_ok=True)
    name = None
    try:
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as output:
            name = output.name
            output.write(image)
        os.replace(name, path)
    finally:
        if name and os.path.exists(name):
            os.unlink(name)
