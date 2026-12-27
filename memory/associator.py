"""Personal anchors and implicit slots, resolved before retrieval."""
import re
from datetime import datetime, timedelta

from core import config, db
from memory import neuro_engine, weights
from memory.extractor import RESIDENCE, clean_place, extract_core_anchor_updates
from memory.temporal_parser import extract_atomic_schedule_events, is_query_or_question

NON_DESTINATION_ACTIVITIES = re.compile(
    r"^(?:哪里|哪儿|吃饭|上班|睡觉|医院|看看|买东西|参加|聚会|打球|打篮球|踢球|打羽毛球|开会|上课|自习|"
    r"体检|检查|看电影|健身|跑步|游泳|逛街|散步|理发|剪头发|取快递|拿快递|办事|约会|面试|考试|答辩|报到|值班)"
)
EXPLICIT_TRAVEL = re.compile(r"怎么走|路线|攻略|一日游|半日游|旅游|旅行|高铁|自驾|车次|机票|票价|从\s*[^，。！？\s]{1,12}\s*(?:到|去|前往)")


def resolve_associations(message: str, profile: dict, active_memories: list[dict], recent_history: list[dict] | None = None) -> dict:
    with db.connect() as con:
        mapping=weights.aliases(con)
    def place(value):
        value=clean_place(value).removesuffix('市')
        return mapping.get(value,value)
    message=weights.canonical(message,mapping)
    notes = profile.get('notes') or {}
    residence = ''
    for item in sorted(active_memories, key=lambda m: str(m.get('recorded_at') or m.get('updated_at') or ''), reverse=True):
        match = re.search(RESIDENCE + r'(?:在)?([一-龥A-Za-z·]{1,24})', item.get('content', ''))
        if match:
            residence = clean_place(match[1]).rstrip('市区县')
            break
    residence = residence or profile.get('city') or notes.get('residence') or config.env.get('CITY') or ''
    residence=place(residence)
    anchors = {'residence_city': residence, 'workplace': notes.get('workplace', ''), 'commute': notes.get('commute', ''), 'taboos': profile.get('taboos', []), 'dietary_preferences': profile.get('dietary_preferences', []), 'routines': profile.get('routines', []), 'upcoming_events': [m for m in active_memories if m.get('category') in ('date', 'event')]}
    anchors['upcoming_events'] = [
        {k: m[k] for k in ('id', 'category', 'content', 'recorded_at', 'valid_from', 'tags')
         if k in m and not isinstance(m[k], (bytes, bytearray, memoryview))}
        for m in anchors['upcoming_events']
    ]
    for item in active_memories:
        updates = extract_core_anchor_updates(item.get('content', ''))
        for field, key in [('workplace', 'workplace'), ('commute', 'commute_mode')]:
            if not anchors[field] and updates.get(key):
                anchors[field] = updates[key]
        for category, field in [('taboo', 'taboos'), ('preference', 'dietary_preferences')]:
            if item.get('category') == category and item.get('content') not in anchors[field]:
                anchors[field] = [*anchors[field], item['content']]
    associations, slots, queries = [], {}, []
    query = message
    explicit = re.search(r'从\s*([^，。！？\s]{1,24}?)\s*(?:到|去|前往)\s*([^，。！？\s]{1,24})', message)
    destination = ''
    if explicit:
        slots['origin'] = place(explicit[1])
        destination = place(explicit[2])
    else:
        match = re.search(r'(?:去一趟|想去|打算去|前往|去|到)\s*([一-龥A-Za-z·]{1,24})', message)
        if not match:
            match = re.search(r'([一-龥A-Za-z·]{2,16}?)(?:怎么走|攻略|一日游|半日游|旅游)', message)
        if match:
            destination = place(match[1])
        if destination and (
            NON_DESTINATION_ACTIVITIES.search(destination)
            or (not EXPLICIT_TRAVEL.search(message) and len(extract_atomic_schedule_events(message)) >= 1)
        ):
            destination = ''
        if destination and residence and destination != residence:
            slots['origin'] = residence
            associations.append(dict(type='implicit_origin', label='居住地自动联想', **{'from': f'常驻{residence}', 'to': f'{residence} → {destination}'}, reason=f'已知先生居住于{residence}，默认按从{residence}出发前往{destination}规划'))
    if destination:
        slots['destination'] = destination
        origin = slots.get('origin', '')
        query = f'从{origin}到{destination} 交通路线 高铁 自驾 时间 票价 攻略' if origin else f'{destination} 交通路线 攻略'
        queries = [f'从{origin}到{destination} 高铁 车次 时间 票价', f'{origin}到{destination} 自驾 路线 攻略'] if origin else [query]
    if residence and re.search('我住在哪|我居住哪里|常住在哪|现居哪里|现在住哪|现在的城市|居住城市|家在哪', message):
        slots.update(city=residence,residence=residence)
    if re.search('吃|餐|美食|菜|饭', message):
        if residence: slots.setdefault('city',residence)
        for key in ('residence_city', 'taboos', 'dietary_preferences'):
            if anchors[key]:
                associations.append({'type': 'dining', 'label': '饮食条件', 'reason': f'{key} {anchors[key]}'})
        query = f'{residence} {message} 忌口{anchors["taboos"]} 偏好{anchors["dietary_preferences"]}'
    if re.search('天气|穿什么|穿搭|户外|温度', message):
        slots['city'] = destination or residence
        query = f'{slots["city"]} {message}'
        associations.append({'type': 'weather', 'label': '活动地点与作息', 'reason': f'{slots["city"]} {anchors["routines"]}'})
    bridged = neuro_engine.recall_by_entities([message, query])
    for item in bridged:
        associations.append({'type': 'entity_bridge', 'label': '相关记忆', 'reason': item['content']})
    for event in anchors['upcoming_events']:
        text = event.get('content', '')
        day = datetime.now().date() + timedelta(days=int('明天' in message))
        if ('明天' in message and '明天' in text) or ('今天' in message and '今天' in text) or day.isoformat() in text:
            associations.append({'type': 'schedule_reminder', 'label': '同期日程提醒', 'reason': text})
    local = bool(re.fullmatch(r'\s*(?:你好|您好|嗨|早上好|晚安|谢谢|在吗)[！!。？?\s]*', message) or re.match(r'^(?:帮我记住|请记住|记住|提醒我|帮我提醒)', message) or re.search('心情|难过|伤心|孤独|陪我|喝了.*水|打卡', message))
    if is_query_or_question(message) and re.search('日程|安排|干啥|干嘛|待办|有什么事', message):
        local = True
        destination = ''
    needs = bool(destination or re.search('路况|交通情况|拥堵|堵不堵|地铁客流|限行|搜一下|查一下|联网|最新|现在|新闻|股价|汇率|比赛|天气|什么时候|多少钱|怎么去|票价|政策|营业|开放|攻略|餐厅|饭店|是什么|为什么|如何|介绍|知识|原理', message)) and not local
    return {'core_anchors': anchors, 'associations': associations, 'inferred_slots': slots, 'rewritten_query': query, 'needs_web_search': needs, 'search_queries': (queries or [query])[:2] if needs else []}
