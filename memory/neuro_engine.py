"""SQLite backed cognitive memory forest with offline-safe semantic recall."""
import asyncio
import json
import logging
import math
import re
import threading
import time
import uuid
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from functools import lru_cache

from core import db, runtime_hooks
from memory import model_router as mr
from memory import temporal_parser, weights

LOGGER=logging.getLogger(__name__)
ROOTS={'work':'工作与项目','family':'家庭与人际','health':'健康与作息','lifestyle':'饮食与消费品味','schedule':'行程与日常计划'}
CUES=re.compile('明天|下周|月底|出差|体检|降价|记得|顺便')
PAST=re.compile('以前|之前|去年|前年|曾经|那次|当初|对比|原来|旧')
RETURN=re.compile('好了|解禁|恢复|又想|再试|犯了|重新')

def _now(): return datetime.now(UTC).isoformat()
def _id(): return uuid.uuid4().hex
def _json(x): return json.dumps(x,ensure_ascii=False)
def _tags(x):
    try: v=json.loads(x or '[]'); return v if isinstance(v,list) else []
    except (ValueError,TypeError): return []
def _tree(text,category='fact'):
    if category=='taboo': return 'health'
    if category=='preference': return 'lifestyle'
    if category in ('date','event','episode'): return 'schedule'
    if re.search('工作|上班|项目|公司|同事|老板',text): return 'work'
    if re.search('家人|父母|老婆|老公|孩子|朋友|生日',text): return 'family'
    if re.search('吃|喝|口味|咖啡|购物|喜欢',text): return 'lifestyle'
    if re.search('明天|下周|日期|行程|会议|预约|出差',text): return 'schedule'
    if re.search('身体|睡|药|过敏|体检|忌|不吃',text): return 'health'
    return 'work'
classify_tree=_tree

_memory_update_lock = threading.RLock()


def _emit_memory_updated(action, count=1):
    """Broadcast through the no-argument runtime hook used by the core app."""
    payload = {"action": str(action), "count": int(count)}
    # runtime_hooks.emit currently accepts only an event name. Keep the payload
    # on the shared hook module for the synchronous callback to capture before
    # emit returns; serialize this small bridge for background worker threads.
    with _memory_update_lock:
        runtime_hooks._memory_updated_payload = payload
        try:
            runtime_hooks.emit("memory_updated")
        finally:
            runtime_hooks._memory_updated_payload = None


def _emit_training_updated(payload):
    with _memory_update_lock:
        runtime_hooks._training_payload = payload
        try:
            runtime_hooks.emit('memory_training_updated')
        finally:
            runtime_hooks._training_payload = None


def _legacy_category(category_or_kind):
    category = str(category_or_kind or "").strip()
    if category in {"preference", "taboo", "date", "event", "fact"}:
        return category
    return {"episode": "event", "anchor": "taboo", "procedure": "fact"}.get(category, "fact")


def _put(con,content,category='fact',tags=None,importance=3,source='auto',legacy_id=None,*,embedded,backfill=False):
    tree=_tree(content,category); now=_now(); pin=int(category=='taboo')
    kind='anchor' if pin else ('episode' if category in ('date','event','episode') else 'fact')
    cur=con.execute('INSERT INTO mem_neurons(id,legacy_memory_id,tree_id,kind,content,tags,importance,pinned,valid_from,recorded_at,source,pending_consolidation) VALUES(?,?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(legacy_memory_id) DO UPDATE SET tree_id=excluded.tree_id,content=excluded.content,tags=excluded.tags,importance=excluded.importance,pinned=excluded.pinned,state="ACTIVE",valid_until=NULL,recorded_at=excluded.recorded_at RETURNING id',(_id(),legacy_id,tree,kind,content,_json(tags or []),max(1,min(5,int(importance))),pin,now,now,source))
    nid=cur.fetchone()[0]
    vectors,model=embedded
    con.execute('UPDATE mem_neurons SET embedding=?,embed_model=? WHERE id=?',(mr.pack_vector(vectors[0]),model,nid))
    con.execute('UPDATE mem_trees SET neuron_count=(SELECT count(*) FROM mem_neurons WHERE tree_id=? AND state="ACTIVE"),updated_at=? WHERE id=?',(tree,now,tree))
    _sync_entities(con, nid, content, category, backfill=backfill)
    return nid

def sync_legacy_memories():
    missing = (
        'SELECT m.* FROM memories m WHERE NOT EXISTS '
        '(SELECT 1 FROM mem_neurons n WHERE n.legacy_memory_id=m.id)'
    )
    with db.connect() as con:
        count = con.execute('SELECT count(*) FROM memories').fetchone()[0]
        rows = con.execute(missing).fetchall()
    with db.connect() as con:
        for active in con.execute("SELECT n.id,n.content,COALESCE(m.category,'fact') AS category FROM mem_neurons n LEFT JOIN memories m ON m.id=n.legacy_memory_id WHERE n.state='ACTIVE' ORDER BY n.recorded_at").fetchall():
            _sync_entities(con, active['id'], active['content'], active['category'], backfill=True)
    if not rows:
        return count
    # Remote embeddings record costs through a separate SQLite writer.
    vectors, model = mr.embed_texts([row['content'] for row in rows])
    created = 0
    with db.connect() as con:
        con.execute('BEGIN IMMEDIATE')
        for original, vec in zip(rows, vectors, strict=True):
            # Another writer may have synced, changed or deleted this row during embedding.
            row = con.execute(missing + ' AND m.id=? AND m.content=?',
                              (original['id'], original['content'])).fetchone()
            if not row:
                continue
            _put(con, row['content'], _legacy_category(row['category']), _tags(row['tags']),
                 row['importance'], row['source'], row['id'], embedded=([vec], model), backfill=True)
            created += 1
    if created:
        _emit_memory_updated("sync", created)
    return count

def _conflict(old,new):
    a,b=old,new
    if re.search('住在|居住于|居住在|搬到|定居在|生活在|家在|常住|常驻|现居',a) and re.search('住在|居住于|居住在|搬到|定居在|生活在|家在|常住|常驻|现居',b): return True
    avoid = '不吃|不喝|不能吃|不能喝|不碰|忌|戒|暂停'
    like = '喜欢|爱吃|爱喝'
    if (re.search(avoid, a) and re.search(like, b)) or (re.search(like, a) and re.search(avoid, b)):
        framing = f'我|最近|以前|{like}|忌口|戒掉|{avoid}|胃疼|过敏'
        obj_a = re.sub(framing, '', a)
        obj_b = re.sub(framing, '', b)
        if _keyword_overlap(obj_a, obj_b):
            return True
    if re.search('改期|改签|取消',b):
        event_terms=('预约','出差','体检','旅行','行程','会议','活动','面试','考试','机票','车票','牙医')
        return any(term in a and term in b for term in event_terms)
    return bool('工作' in a and '工作' in b and a != b)

def _trigger(con,nid,text,tree):
    if not CUES.search(text): return
    title=text[:60]; trigid=_id(); now=_now()
    con.execute('INSERT INTO prospective_triggers(id,neuron_id,tree_id,title,spoken_prompt,trigger_type,trigger_expr,created_at) VALUES(?,?,?,?,?,?,?,?)',(trigid,nid,tree,title,'先生，记得：'+title,'keyword',_json({'keywords':list(dict.fromkeys(CUES.findall(text)))}),now))
    con.execute('INSERT OR IGNORE INTO mem_fibers(id,src_id,dst_id,fiber_type,relation,valid_from,recorded_at) VALUES(?,?,?,?,?,?,?)',(_id(),nid,trigid,'TRIGGER','anticipates',now,now))

def _retire(con,old,now,nid=None):
    con.execute("UPDATE mem_neurons SET state='DORMANT',valid_until=?,superseded_by=? WHERE id=?",(now,nid,old['id']))
    if nid:
        con.execute("INSERT OR IGNORE INTO mem_fibers(id,src_id,dst_id,fiber_type,relation,valid_from,recorded_at) VALUES(?,?,?,'TEMPORAL','supersedes',?,?)",(_id(),nid,old['id'],now,now))
    con.execute("UPDATE mem_trees SET tree_version=tree_version+1,neuron_count=(SELECT count(*) FROM mem_neurons WHERE tree_id=mem_trees.id AND state='ACTIVE'),updated_at=? WHERE id=?",(now,old['tree_id']))

def _associate(con,src,dst,now,shortcut=False):
    con.execute("""INSERT INTO mem_fibers(id,src_id,dst_id,fiber_type,relation,weight,valid_from,recorded_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(src_id,dst_id,fiber_type,relation) DO UPDATE SET
    weight=CASE WHEN excluded.fiber_type='PRIMED_SHORTCUT' THEN .85 ELSE min(1.5,weight+.08) END""",
    (_id(),src,dst,'PRIMED_SHORTCUT' if shortcut else 'ASSOCIATIVE','semantic',.85 if shortcut else .6,now,now))

def ingest_fact(content,category='fact',tags=None,importance=3,source='auto',*,action='ADD',target_id=None):
    text=str(content or '').strip()
    if not text and action!='INVALIDATE': return None
    category = _legacy_category(category)
    tree=_tree(text,category)
    embedded=mr.embed_texts([text]) if text else None
    now=_now()
    with db.connect() as con:
        con.execute('BEGIN IMMEDIATE')
        if action=='ADD':
            existing=con.execute(
                "SELECT n.id,n.legacy_memory_id FROM mem_neurons n "
                "JOIN memories m ON m.id=n.legacy_memory_id "
                "WHERE n.state='ACTIVE' AND n.content=? AND m.category=? "
                "ORDER BY n.recorded_at DESC LIMIT 1", (text,category)
            ).fetchone()
            if existing:
                _sync_entities(con, existing['id'], text, category)
                return {'id':existing['id'],'legacy_memory_id':existing['legacy_memory_id'],
                        'category':category,'content':text,'tags':tags or [],
                        'importance':importance,'source':source}
            conflicts=[r for r in con.execute("SELECT id,tree_id,content FROM mem_neurons WHERE state='ACTIVE'") if _conflict(r['content'],text)]
        else:
            target=con.execute("SELECT id,tree_id,legacy_memory_id FROM mem_neurons WHERE id=? AND state='ACTIVE'",(target_id,)).fetchone()
            if not target:return None
            conflicts=[] if action=='LINK' else [target]
        legacy_id = None
        if text:
            # A neuron produced through any ingestion path gets a matching row
            # in the legacy memories table immediately.
            cur = con.execute(
                'INSERT INTO memories(category,content,tags,importance,source,created_at,updated_at) '
                'VALUES(?,?,?,?,?,?,?)',
                (category,text,_json(tags or []),max(1,min(5,int(importance))),source,now,now),
            )
            legacy_id = cur.lastrowid
        nid=_put(con,text,category,tags,importance,source,legacy_id,embedded=embedded) if text else None
        for old in conflicts:
            _retire(con,old,now,nid)
            if action == 'UPDATE' and old['legacy_memory_id'] is not None:
                con.execute('DELETE FROM memories WHERE id=?', (old['legacy_memory_id'],))
        if not nid:
            if target['legacy_memory_id'] is not None:
                con.execute('DELETE FROM memories WHERE id=?', (target['legacy_memory_id'],))
            _emit_memory_updated("invalidated", 1)
            return {'id': target_id, 'category': category, 'content': '', 'invalidated': True}
        if action=='LINK':_associate(con,nid,target_id,now)
        _trigger(con,nid,text,tree)
    try:
        prime_neuron_locally(nid)
    except Exception:
        LOGGER.exception('Priming failed for %s',nid)
    _emit_memory_updated("updated" if action == "UPDATE" else "created", 1)
    return {'id':nid,'legacy_memory_id':legacy_id,'category':category,'content':text,
            'tags':tags or [],'importance':importance,'source':source}

def ingest_message_sync(message):
    from memory.extractor import (
        MAX_CONTENT,
        SPLIT,
        _candidates,
        _duplicate,
        _hedged,
        _is_question,
        _norm,
    )
    result=[]
    if temporal_parser.is_query_or_question(message):
        return result
    if _is_question(message): return result
    events = temporal_parser.extract_atomic_schedule_events(message)
    if events:
        return save_structured_events(events)
    with db.connect() as con:
        known=[dict(r) for r in con.execute(
            'SELECT n.content,n.tags,n.importance,n.legacy_memory_id AS id,'
            'COALESCE(m.category, CASE n.kind WHEN "anchor" THEN "taboo" WHEN "episode" THEN "event" '
            'WHEN "procedure" THEN "fact" ELSE "fact" END) AS category '
            'FROM mem_neurons n LEFT JOIN memories m ON m.id=n.legacy_memory_id WHERE n.state="ACTIVE"'
        )]
    pending = []
    new_seen=set()
    for clause in SPLIT.split(str(message or '')):
        if not clause.strip() or _hedged(clause): continue
        for category,content,importance in _candidates(clause):
            clean=content.strip()[:MAX_CONTENT]
            if len(clean)<2 or _norm(clean) in new_seen or _duplicate(category,clean,known): continue
            pending.append((category, clean, importance))
            known.append({'category': category, 'content': clean})
            new_seen.add(_norm(clean))
            if len(pending) == 3:
                break
        if len(pending) == 3:
            break
    if pending:
        vectors, model = mr.embed_texts([clean for _, clean, _ in pending])
        neuron_ids = []
        with db.connect() as con:
            for (category, clean, importance), vec in zip(pending, vectors, strict=True):
                now=_now()
                cur=con.execute(
                    'INSERT INTO memories(category,content,tags,importance,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
                    (category,clean,_json(['auto']),importance,'auto',now,now),
                )
                legacy_id=cur.lastrowid
                conflicts=[r for r in con.execute("SELECT id,tree_id,content FROM mem_neurons WHERE state='ACTIVE'") if _conflict(r['content'],clean)]
                nid=_put(con,clean,category,['auto'],importance,'auto',legacy_id,embedded=([vec], model))
                for old in conflicts:
                    _retire(con,old,now,nid)
                _trigger(con,nid,clean,_tree(clean,category))
                item={'id':legacy_id,'category':category,'content':clean,'tags':['auto'],'importance':importance,'source':'auto','created_at':now,'updated_at':now}
                result.append(item)
                neuron_ids.append(nid)
        for nid in neuron_ids:
            try:
                prime_neuron_locally(nid)
            except Exception:
                LOGGER.exception('Priming failed for %s', nid)
    if result:
        _emit_memory_updated("created", len(result))
    if not result and CUES.search(message):
        saved = ingest_fact(message[:120],'episode',importance=3)
        if saved and saved.get("legacy_memory_id") is not None:
            with db.connect() as con:
                row = con.execute('SELECT * FROM memories WHERE id=?', (saved['legacy_memory_id'],)).fetchone()
            if row:
                item = dict(row)
                item['tags'] = _tags(row['tags'])
                item['importance'] = int(row['importance'])
                result.append(item)
    return result


def save_structured_events(events, ref_dt=None, *, ignore_neuron_ids=None):
    """Persist normalized schedule events with embeddings prepared before writing."""
    normalized = []
    for event in events:
        if not isinstance(event, dict):
            continue
        title = str(event.get('title') or '').strip()
        if not title or temporal_parser.is_query_or_question(title):
            continue
        if event.get('event_date') and event.get('sort_minutes') is not None:
            normalized.append(event)
            continue
        hint = event.get('date_hint') or event.get('event_date') or '今天'
        parsed = temporal_parser.extract_atomic_schedule_events(
            f"{hint} {event.get('time_label') or ''} {title}", ref_dt
        )
        normalized.extend(parsed)
    unique = {}
    for event in normalized:
        key = (event['event_date'], event['sort_minutes'], re.sub(r'\W', '', event['title']).lower())
        unique[key] = event
    pending = list(unique.values())
    if not pending:
        return []
    vectors, model = mr.embed_texts([e['content'] for e in pending])
    saved = []
    ignored_ids = set(ignore_neuron_ids or ())
    with db.connect() as con:
        con.execute('BEGIN IMMEDIATE')
        existing_keys = set()
        existing_rows = con.execute(
            "SELECT n.id,n.content,n.tags,n.recorded_at FROM mem_neurons n LEFT JOIN memories m "
            "ON m.id=n.legacy_memory_id WHERE n.state='ACTIVE' AND "
            "(COALESCE(m.category,n.kind) IN ('event','date','episode') OR n.tags LIKE '%date:%')"
        ).fetchall()
        for row in existing_rows:
            if row['id'] in ignored_ids:
                continue
            try:
                recorded = datetime.fromisoformat(row['recorded_at']).replace(tzinfo=None)
            except (TypeError, ValueError):
                recorded = ref_dt
            for current in temporal_parser.extract_atomic_schedule_events(row['content'], recorded):
                existing_keys.add((
                    current['event_date'], current['sort_minutes'],
                    re.sub(r'\W', '', current['title']).lower(),
                ))
        for event, vec in zip(pending, vectors, strict=True):
            event_key = (
                event['event_date'], event['sort_minutes'],
                re.sub(r'\W', '', event['title']).lower(),
            )
            if event_key in existing_keys:
                continue
            tags = ['auto', *event['tags']]
            existing = con.execute(
                "SELECT id FROM mem_neurons WHERE state='ACTIVE' AND content=?", (event['content'],)
            ).fetchone()
            if existing:
                continue
            now = _now()
            cur = con.execute(
                'INSERT INTO memories(category,content,tags,importance,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
                ('event', event['content'], _json(tags), 4, 'auto', now, now),
            )
            legacy_id = cur.lastrowid
            nid = _put(con, event['content'], 'event', tags, 4, 'auto', legacy_id, embedded=([vec], model))
            con.execute(
                'INSERT INTO prospective_triggers(id,neuron_id,tree_id,title,spoken_prompt,trigger_type,trigger_expr,created_at) '
                'VALUES(?,?,?,?,?,?,?,?)',
                (_id(), nid, 'schedule', event['title'], '先生，记得：' + event['title'], 'time_window',
                 _json({'date': event['event_date'], 'time': event['time_label'], 'period': event['period']}), now),
            )
            saved.append(dict(event, id=legacy_id, neuron_id=nid, category='event', tags=tags, importance=4, source='auto'))
            existing_keys.add(event_key)
    if saved:
        _emit_memory_updated('created', len(saved))
    return sorted(saved, key=lambda x: (x['event_date'], x['sort_minutes']))

def _items(data,key):
    values=data.get(key) if isinstance(data,dict) else None
    return [v for v in values[:5] if isinstance(v,dict)] if isinstance(values,list) else []

def _save_trigger(con,item,anticipation=False):
    title=item.get('title')
    kind=item.get('trigger_type','time_window' if anticipation else 'keyword')
    expr=item.get('trigger_expr',{})
    if not isinstance(title,str) or not title.strip() or not isinstance(expr,dict):return 0
    if kind not in ('time_window','weather','keyword','entity_reunion','habit_deviation','idle'):return 0
    if kind=='idle' and not isinstance(expr.get('minutes',30),(int,float)):return 0
    keys=expr.get('keywords',[])
    if not isinstance(keys,list) or not all(isinstance(k,str) for k in keys):return 0
    title=title.strip()[:120]
    spoken=item.get('spoken_prompt') or '先生，记得：'+title
    if not isinstance(spoken,str):return 0
    return con.execute("""INSERT INTO prospective_triggers(id,tree_id,title,spoken_prompt,trigger_type,trigger_expr,created_at)
        SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM prospective_triggers WHERE title=? AND status='pending')""",
        (_id(),_tree(title),title,spoken,kind,_json(expr),_now(),title)).rowcount

def _enrich(message,reply_text,client):
    with db.connect() as con:
        rows=con.execute("SELECT id,content,tree_id,valid_from,embedding,embed_model FROM mem_neurons WHERE state='ACTIVE'").fetchall()
    similarity=_similarities(message,rows)
    terms=_index_keywords(message)
    rows.sort(key=lambda r:similarity[r['id']]+len(terms & _index_keywords(r['content']))/max(1,len(terms)),reverse=True)
    candidates=[{k:r[k] for k in ('id','content','tree_id','valid_from')} for r in rows[:5]]
    result=mr.complete_json(
        'Extract only explicit durable user facts. Do not infer sensitive facts. Return JSON '
        '{facts:[{action:ADD|UPDATE|INVALIDATE|LINK,target_id,content,category,importance,tags}],'
        'triggers:[{title,spoken_prompt,trigger_type,trigger_expr}]}. Use existing_candidates IDs for all non-ADD actions. '
        'Omit content for INVALIDATE without replacement. Categories: fact, preference, taboo, date, event.',
        _json({'message': message,'reply': str(reply_text)[:1000],'existing_candidates': candidates}),slot='fast',client=client)
    added=0
    for fact in _items(result,'facts'):
        action=fact.get('action','ADD'); target=fact.get('target_id')
        if action not in ('ADD','UPDATE','INVALIDATE','LINK'):continue
        if action!='ADD' and target not in [r['id'] for r in candidates]:continue
        content=fact.get('content',''); category=fact.get('category','fact'); tags=fact.get('tags',[]); importance=fact.get('importance',3)
        if not isinstance(content,str) or category not in ('fact','preference','taboo','date','event'):continue
        if type(importance) is not int or not isinstance(tags,list) or not all(isinstance(t,str) for t in tags):continue
        added+=bool(ingest_fact(content[:120],category,tags[:8],importance,'llm',action=action,target_id=target))
    with db.connect() as con:
        triggers=sum(_save_trigger(con,t) for t in _items(result,'triggers'))
    return {'facts_added': added,'triggers_added': triggers}

async def enrich_message_async(message,reply_text='',client=None):
    try:
        return await asyncio.to_thread(_enrich,str(message)[:2000],reply_text,client)
    except Exception:
        LOGGER.exception('Optional memory enrichment failed')
        return {'facts_added': 0,'triggers_added': 0}

def _intent(query,intent):
    if intent:return intent
    for key,pat in [('food','吃|喝|餐|饮食|饭|菜|美食|忌口|过敏|餐厅'),('travel','旅行|出差|路线|酒店|怎么走|穿什么|天气|出发'),('health','健康|身体|睡|药|运动'),('work','工作|项目|公司'),('family','家人|父母|孩子|朋友|妈妈|爸爸|老婆'),('shopping','买|购物|价格|商品'),('schedule','日程|提醒|什么时候|安排')]:
        if re.search(pat,query):return key
    return 'general'

def _keywords(text): return set(re.findall(r'[\u3400-\u9fff]{2,}|[a-z0-9]+',text.lower()))

def _index_keywords(text):
    found = set(_keywords(text))
    for run in re.findall(r'[\u3400-\u9fff]+', str(text).lower()):
        found.update(run[index:index + 2] for index in range(len(run) - 1))
    return found

def _keyword_overlap(query, content):
    return bool(_index_keywords(query) & _index_keywords(content))

@lru_cache(maxsize=64)
def _query_vec_cache(query,provider,model):
    vectors,actual=mr.embed_texts([query],mode='query')
    return vectors[0] if actual!=mr.LOCAL_MODEL else []

def _similarities(query,rows,offline=False):
    local=mr.local_vector(query);remote=[]
    if not offline and any(r['embed_model'] not in ('',mr.LOCAL_MODEL) for r in rows):
        slot=mr.router_status().get('embed',{})
        if slot.get('configured') and slot.get('model')!=mr.LOCAL_MODEL:
            remote=_query_vec_cache(query,slot.get('provider'),slot.get('model'))
    scores={}
    for r in rows:
        nv=mr.local_vector(r['content']) if offline and r['embed_model']!=mr.LOCAL_MODEL else mr.unpack_vector(r['embedding'])
        qv=remote if len(nv)==len(remote) else local
        scores[r['id']]=mr.cosine_similarity(nv,qv) if len(nv)==len(qv) else 0.
    return scores

def _date(value):
    dt=datetime.fromisoformat(str(value))
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)

def _activation(row,now):
    days=max(0,(now-_date(row['last_recalled_at'] or row['valid_from'])).total_seconds()/86400)
    score=math.log1p(row['recall_count'])+1/math.sqrt(1+days)+.25*row['importance']
    return max(1.5,score) if row['pinned'] else score

INTENT_ROUTING={
 'food':({'lifestyle':1.6,'health':1.5},{'ASSOCIATIVE':1.2,'PRIMED_SHORTCUT':1.3}),
 'travel':({'schedule':1.6,'family':1.3,'health':1.3,'work':1.2},{'ASSOCIATIVE':1.2}),
 'health':({'health':1.7},{'PRIMED_SHORTCUT':1.3}),
 'work':({'work':1.6,'schedule':1.3},{'HIERARCHY':1.2}),
 'family':({'family':1.6,'schedule':1.3},{'ASSOCIATIVE':1.2}),
 'shopping':({'lifestyle':1.6},{'PRIMED_SHORTCUT':1.2}),
 'schedule':({'schedule':1.6,'work':1.3},{'TEMPORAL':1.2})}

def _propagate(con,rows,seeds,similarity,intent,bundle=None):
    bundle=bundle or weights.get_active_bundle()
    _,types=INTENT_ROUTING.get(intent,({},{}))
    domains=bundle['routing_bias'].get(intent,{})
    graph=defaultdict(list)
    for f in con.execute("SELECT * FROM mem_fibers WHERE state='ACTIVE'"):
        u,v=f['src_id'],f['dst_id']
        if u in rows and v in rows:
            graph[u].append((v,f))
            if f['fiber_type']=='ASSOCIATIVE':graph[v].append((u,f))
    trace=[];fibers={};total=Counter();front=seeds
    for hop in (1,2):
        nxt=Counter()
        for u,mass in front.items():
            damp=1/math.sqrt(max(1,len(graph[u])))
            for v,f in graph[u]:
                domain=rows[v]['tree_id'].split(':')[0];kind=f['fiber_type'];align=max(0.,similarity[v])
                pruned=align<bundle['pruning_threshold'] and kind!='PRIMED_SHORTCUT' and domain not in domains
                gain=.05 if pruned else .35+.65*align
                if hop==2:gain*=bundle['hop2_decay']
                route=domains.get(domain,1)*types.get(kind,1)
                flow=mass*f['weight']*damp*max(.05,1-f['inhibition'])*gain*route
                nxt[v]+=flow
                trace.append({'from_id': u,'to_id': v,'hop': hop,'flow': flow,'align': align,'pruned': pruned,'reason': 'off_topic' if pruned else 'intent' if domain in domains else 'shortcut' if kind=='PRIMED_SHORTCUT' else 'aligned'})
                fibers[f['id']]={'id': f['id'],'src_id': f['src_id'],'dst_id': f['dst_id'],'type': kind,'relation': f['relation']}
        total.update(nxt);front=nxt
    return total,sorted(trace,key=lambda x:-x['flow'])[:12],list(fibers.values())

_HISTORY="""SELECT d.id,d.content,d.tags,d.valid_from,d.valid_until,a.id AS successor,a.content AS superseded_by_content
FROM mem_neurons d LEFT JOIN mem_fibers f ON f.dst_id=d.id AND f.fiber_type='TEMPORAL' AND f.relation='supersedes'
LEFT JOIN mem_neurons a ON a.id=coalesce(d.superseded_by,f.src_id) WHERE d.state='DORMANT' ORDER BY d.valid_until DESC"""

def _semantic(row):
    return {t for t in _tags(row['tags']) if isinstance(t,str) and t and t not in ('auto','manual')}

def _wake(con,query,seeds):
    reason='temporal_retrospect' if PAST.search(query) else 'relapse_or_unban' if RETURN.search(query) else 'causal_trace' if re.search('为什么|原因|怎么会',query) else None
    result=[]
    for r in con.execute(_HISTORY):
        entities=_semantic(r)|set(re.findall(r'(?:住在|搬到|定居在|去过|来自|地址是?|朋友|喜欢|爱吃|不吃)([一-龥]{2,8})',r['content']))
        explicit=any(t.lower() in query.lower() for t in entities)
        linked=r['successor'] in seeds
        overlap=_keyword_overlap(query,r['content'])
        if explicit or (overlap and (reason or linked)) or (reason and linked and _keyword_overlap(query,r['superseded_by_content'])):
            item={k:r[k] for k in ('id','content','valid_from','valid_until','superseded_by_content')}
            result.append(dict(item,wakeup_reason=reason or 'entity_reunion'))
    return result

def recall_guided(query,intent=None,limit=8,now=None,allow_dormant_wakeup=True,*,weight_override=None,return_features=False):
    start=time.monotonic(); query=str(query or ''); intent=_intent(query,intent); words=_keywords(query); moment=_date(now or _now()); at=moment.isoformat(); primed=False; capsule_ids=[]
    with db.connect() as con:
        bundle=weight_override if weight_override is not None else weights.get_active_bundle()
        query=weights.canonical(query,weights.aliases(con))
        candidates=con.execute("SELECT * FROM mem_neurons WHERE state='ACTIVE'").fetchall()
        boosts=set()
        query_keys = _index_keywords(query)
        caprows = con.execute(
            'SELECT DISTINCT c.* FROM mem_primed_capsules c '
            'JOIN mem_capsule_keys k ON k.capsule_id=c.id '
            'JOIN mem_trees t ON t.id=c.tree_id AND t.tree_version=c.tree_version '
            "JOIN mem_neurons anchor ON anchor.id=c.anchor_neuron_id AND anchor.state='ACTIVE' "
            'WHERE c.expires_at>? AND k.keyword IN ({})'.format(
                ','.join('?' for _ in query_keys)
            ),
            (at, *query_keys),
        ).fetchall() if query_keys else []
        for cap in caprows:
            kws=set(_tags(cap['trigger_keywords']))
            if any(_keyword_overlap(query,k) for k in kws) or bool(words & kws):
                primed=True; capsule_ids.append(cap['id']); boosts.update(json.loads(cap['capsule_json']).get('neurons',[]))
        rows={r['id']:r for r in candidates}
        similarity=_similarities(query,candidates,weight_override is not None)
        idf=weights.get_idf_map(con)
        entities={r[0] for r in con.execute('SELECT neuron_id FROM mem_entity_links JOIN mem_entities ON entity_id=id WHERE instr(?,name)>0',(query,))}
        features={}
        score=Counter()
        domains=bundle['routing_bias'].get(intent,{})
        for n,r in rows.items():
            text=r['content'].lower()
            keys=_index_keywords(text+' '+r['summary']+' '+r['tags'])
            lexical=sum(min(3,idf.get(t,1))*len(t) for t in query_keys & keys)
            age=max(0,(moment-_date(r['last_recalled_at'] or r['valid_from'])).days)
            home=bool(re.search('住在|居住于|搬到|常住|现居|家在|定居在',text))
            domain=domains.get(r['tree_id'].split(':')[0],1)-1
            if home and intent=='travel':domain+=3
            if home and re.search('天气|穿什么|住|居住|常住|现居|搬到|家在哪|从哪|出发|附近|周末|散步|旅游|路线|哪里|城市|地点',query):domain+=3
            features[n]={'idf_lexical':math.log1p(lexical)/2,'vec_sim':max(0,similarity[n]),'ppr_flow':0.,'entity_hit':float(n in entities),'capsule_hit':float(n in boosts),'recency_decay':1/math.sqrt(1+age),'importance_norm':r['importance']/5,'pinned_flag':float(r['pinned']),'domain_match':domain,'recall_affinity':math.tanh(r['recall_count']/10)}
            score[n]=weights.score_features(features[n],bundle,intent)
        seeds={k:min(1,v) for k,v in score.most_common(6)}
        flows,trace,fibers=_propagate(con,rows,seeds,similarity,intent,bundle)
        for n,f in features.items():
            f['ppr_flow']=math.log1p(flows[n])
            score[n]=weights.score_features(f,bundle,intent)
        ranked=sorted(rows,key=lambda n:(intent=='food' and rows[n]['pinned'] and (features[n]['entity_hit']>0 or features[n]['idf_lexical']>0),score[n]),reverse=True)
        extra={}
        if return_features:
            extra['candidate_features']=[{'id':n,'neuron_id':n,'content':rows[n]['content'],'tree_id':rows[n]['tree_id'],'kind':rows[n]['kind'],'score':score[n],'features':features[n]} for n in ranked[:24]]
        active=[]
        for n in ranked[:limit]:
            row=rows[n]
            active.append({'id': n,'legacy_memory_id': row['legacy_memory_id'],'category': 'taboo' if row['pinned'] else row['kind'],'content': row['content'],'tags': _tags(row['tags']),'importance': row['importance'],'similarity': round(similarity[n],3)})

        dormant=_wake(con,query,seeds) if allow_dormant_wakeup else []
        if weight_override is None:
            con.executemany('UPDATE mem_neurons SET recall_count=recall_count+1,last_recalled_at=? WHERE id=?',[(at,n) for n in ranked[:limit]])
            con.executemany('UPDATE mem_primed_capsules SET hits=hits+1 WHERE id=?',[(cid,) for cid in capsule_ids])
    return {**extra,'active_memories':active[:limit],'dormant_chain':dormant,'primed_hit':primed,'intent':intent,'steering_trace':trace,'activated_fibers':fibers,'latency_ms':round((time.monotonic()-start)*1000,2)}

def prime_neuron_locally(neuron_id,limit=12):
    with db.connect() as con:
        row=con.execute('SELECT * FROM mem_neurons WHERE id=?',(neuron_id,)).fetchone()
        if not row or row['state']!='ACTIVE':return None
        if row['importance']<4 and not row['pinned'] and row['kind'] not in ('anchor','procedure') and not (CUES.search(row['content']) or re.search('地址|住在|搬到|家人|父母|朋友|同事|过敏|忌口|计划|预约|旅行',row['content'])):return None
        now=_now();tags=_semantic(row);terms=_index_keywords(row['content']);vec=mr.unpack_vector(row['embedding'])
        home=[];cross=[]
        for other in con.execute("SELECT * FROM mem_neurons WHERE state='ACTIVE' AND id<>?",(neuron_id,)):
            cos=mr.cosine_similarity(vec,mr.unpack_vector(other['embedding']))
            shared=(tags|terms)&(_semantic(other)|_index_keywords(other['content']))
            same=other['tree_id']==row['tree_id'] or other['tree_id'].startswith(row['tree_id']+':')
            if same or cos>=.22 or shared:
                (home if same else cross).append((cos+bool(shared),other,shared))
        def best(items):return sorted(items,key=lambda x:-x[0])
        cross=best(cross)[:3]
        rel=best(best(home)[:max(0,limit-len(cross))]+cross)[:limit]
        for index,(score,other,shared) in enumerate(rel):
            _associate(con,neuron_id,other['id'],now)
            if index<2 and other['recorded_at']<=row['recorded_at'] and score>=.22:
                evolved=list(dict.fromkeys(_tags(other['tags'])+sorted(tags)+sorted(shared,key=lambda t:(-len(t),t))))[:8]
                con.execute('UPDATE mem_neurons SET tags=? WHERE id=?',(_json(evolved),other['id']))
        direct=[o['id'] for _,o,_ in rel]
        shortcuts=direct[:2]
        for mid in direct[:2]:
            hop=con.execute("""SELECT n.id FROM mem_fibers f JOIN mem_neurons n ON n.id=CASE WHEN f.src_id=? THEN f.dst_id ELSE f.src_id END
            WHERE (f.src_id=? OR f.dst_id=?) AND f.state='ACTIVE' AND f.fiber_type='ASSOCIATIVE' AND n.state='ACTIVE' AND n.id<>?
            ORDER BY f.weight*(1-f.inhibition) DESC LIMIT 1""",(mid,mid,mid,neuron_id)).fetchone()
            if hop and hop[0] not in shortcuts:shortcuts.append(hop[0])
        for dst in shortcuts:_associate(con,neuron_id,dst,now,True)
        tree=con.execute('SELECT tree_version FROM mem_trees WHERE id=?',(row['tree_id'],)).fetchone()[0]
        kws=sorted(tags|_keywords(row['content']))[:16]
        con.execute('DELETE FROM mem_primed_capsules WHERE anchor_neuron_id=?',(neuron_id,))
        cid=_id(); con.execute('INSERT INTO mem_primed_capsules(id,anchor_neuron_id,tree_id,tree_version,trigger_keywords,capsule_json,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?)',(cid,neuron_id,row['tree_id'],tree,_json(kws),_json({'neurons':list(dict.fromkeys([neuron_id]+direct+shortcuts))}),(datetime.now(UTC)+timedelta(days=7)).isoformat(),_now()))
        con.executemany(
            'INSERT INTO mem_capsule_keys(keyword,capsule_id) VALUES(?,?)',
            [(key, cid) for key in _index_keywords(' '.join(kws))],
        )
        return cid

def record_feedback(target_type,target_id,feedback,note=''):
    if feedback not in {'accepted','dismissed','corrected','irrelevant'}:raise ValueError('invalid feedback')
    with db.connect() as con:
        if target_type=='trigger':
            status='accepted' if feedback=='accepted' else 'dismissed'
            con.execute('UPDATE prospective_triggers SET feedback=?,status=? WHERE id=?',(feedback,status,target_id))
            cost=-.04 if feedback=='accepted' else .06
            con.execute('UPDATE habit_patterns SET interruption_cost=max(.05,min(.85,interruption_cost+?)) WHERE domain=(SELECT tree_id FROM prospective_triggers WHERE id=?)',(cost,target_id))
        elif target_type=='neuron':
            con.execute('UPDATE mem_fibers SET weight=min(1.5,weight+.08),inhibition=max(0,inhibition-.05) WHERE src_id=? OR dst_id=?',(target_id,target_id)) if feedback=='accepted' else con.execute('UPDATE mem_fibers SET weight=max(.05,weight-.12),inhibition=min(.95,inhibition+.25) WHERE src_id=? OR dst_id=?',(target_id,target_id))
        elif target_type=='episode':
            reward={'accepted':1.0,'dismissed':-0.5,'corrected':-1.0,'irrelevant':-0.25}[feedback]
            con.execute('UPDATE mem_recall_episodes SET reward=?,feedback_source=?,reply_excerpt=COALESCE(reply_excerpt,?) WHERE id=?',(reward,'explicit_feedback',note,target_id))
        elif target_type=='fiber':
            if feedback=='accepted': con.execute('UPDATE mem_fibers SET weight=min(1.5,weight+.08),inhibition=max(0,inhibition-.05) WHERE id=?',(target_id,))
            else: con.execute('UPDATE mem_fibers SET weight=max(.05,weight-.12),inhibition=min(.95,inhibition+.25) WHERE id=?',(target_id,))
    return {'ok':True}

def wipe_neuron(neuron_id):
    with db.connect() as con:
        row=con.execute('SELECT legacy_memory_id FROM mem_neurons WHERE id=?',(neuron_id,)).fetchone()
        if not row:return False
        con.execute('DELETE FROM mem_fibers WHERE src_id=? OR dst_id=?',(neuron_id,neuron_id)); con.execute('DELETE FROM mem_primed_capsules WHERE anchor_neuron_id=?',(neuron_id,)); con.execute('DELETE FROM prospective_triggers WHERE neuron_id=?',(neuron_id,)); con.execute('DELETE FROM mem_neurons WHERE id=?',(neuron_id,))
        if row[0] is not None:con.execute('DELETE FROM memories WHERE id=?',(row[0],))
    _emit_memory_updated("wiped", 1)
    return True

def _trigger_matches(row, expr, ctx, now_dt):
    ttype = row['trigger_type']
    fire_after = row['fire_after']
    expires_at = row['expires_at']
    if fire_after and _date(fire_after) > now_dt:
        return False
    if expires_at and _date(expires_at) < now_dt:
        return False
    if ttype == 'keyword':
        text = str(ctx.get('recent_message') or '')
        keywords = expr.get('keywords') or []
        return bool(keywords) and any(k in text for k in keywords)
    if ttype == 'idle':
        return float(ctx.get('idle_minutes', 0)) >= float(expr.get('minutes', 30))
    if ttype == 'weather':
        cond = str(ctx.get('weather_condition') or '')
        wanted = expr.get('conditions') or expr.get('keywords') or ['雨', '雪', '雷', '暴', '降温', '雾']
        temp = ctx.get('temperature_c')
        max_temp = expr.get('max_temp_c')
        min_temp = expr.get('min_temp_c')
        if isinstance(temp, (int, float)):
            if isinstance(max_temp, (int, float)) and temp <= max_temp:
                return True
            if isinstance(min_temp, (int, float)) and temp >= min_temp:
                return True
        return bool(cond) and any(str(w) in cond for w in wanted)
    if ttype == 'time_window':
        hour_start = expr.get('hour_start')
        hour_end = expr.get('hour_end')
        if isinstance(hour_start, int) and isinstance(hour_end, int):
            local_hour = ctx.get('local_hour', datetime.now().hour)
            if hour_start <= hour_end:
                return hour_start <= local_hour <= hour_end
            return local_hour >= hour_start or local_hour <= hour_end
        return True
    if ttype == 'entity_reunion':
        hay = ' '.join(str(ctx.get(k) or '') for k in ('recent_message', 'city', 'upcoming_titles'))
        entities = expr.get('entities') or expr.get('keywords') or []
        return not entities or any(str(e) in hay for e in entities)
    return True


def evaluate_proactive_triggers(context=None,threshold=None):
    from core import config
    ctx=context or {}
    now_dt=_date(ctx.get('now')) if ctx.get('now') else datetime.now(UTC)
    now_iso=now_dt.isoformat()
    threshold=float(threshold if threshold is not None else config.value('PROACTIVE_WILLINGNESS_THRESHOLD',.55))
    out=[]
    with db.connect() as con:
        for row in con.execute("SELECT * FROM prospective_triggers WHERE status='pending'"):
            expr=json.loads(row['trigger_expr'] or '{}')
            if row['expires_at'] and _date(row['expires_at']) < now_dt:
                con.execute("UPDATE prospective_triggers SET status='expired' WHERE id=?",(row['id'],))
                continue
            if not _trigger_matches(row, expr, ctx, now_dt):
                continue
            domain=con.execute('SELECT interruption_cost FROM habit_patterns WHERE domain=?',(row['tree_id'],)).fetchone()
            interruption=domain[0] if domain else .3
            willing=round(row['confidence']*row['value_score']-interruption,3)
            out.append({
                'id': row['id'],
                'tree_id': row['tree_id'],
                'trigger_type': row['trigger_type'],
                'title': row['title'],
                'spoken_prompt': row['spoken_prompt'],
                'willingness': willing,
                'should_speak': willing>=threshold,
                'should_surface': willing>=threshold-.18,
            })
            con.execute('UPDATE prospective_triggers SET last_evaluated_at=? WHERE id=?',(now_iso,row['id']))
    return sorted(out,key=lambda x:x['willingness'],reverse=True)


async def dispatch_due_anticipations(
    context=None,
    *,
    broadcast=None,
    voice_dispatcher=None,
    quiet=False,
    max_per_tick=1,
):
    """Evaluate pending anticipations against live context, push to HUD, and speak when willing."""
    from core import config

    candidates = evaluate_proactive_triggers(context=context)
    voice_enabled = config.enabled('PROACTIVE_VOICE')
    fired = []
    now_iso = _now()
    for item in candidates:
        if len(fired) >= max_per_tick:
            break
        if not item['should_surface']:
            continue
        will_speak = bool(item['should_speak'] and voice_enabled and not quiet)
        with db.connect() as con:
            cur = con.execute(
                "UPDATE prospective_triggers SET status='fired', fired_at=? WHERE id=? AND status='pending'",
                (now_iso, item['id']),
            )
            if not cur.rowcount:
                continue
        event_payload = {
            'id': f"anticipation-{item['id']}",
            'triggerId': item['id'],
            'category': 'anticipation',
            'title': item['title'],
            'message': item['spoken_prompt'],
            'silent': not will_speak,
            'willingness': item['willingness'],
            'createdAt': datetime.now().strftime('%H:%M'),
        }
        if broadcast is not None:
            try:
                await broadcast('reminder', event_payload)
            except Exception:
                LOGGER.exception('Failed broadcasting anticipation %s', item['id'])
        if will_speak and voice_dispatcher is not None:
            try:
                await voice_dispatcher.dispatch(
                    item['spoken_prompt'],
                    scene='reminder',
                    respect_dnd=True,
                    source='anticipation',
                )
            except Exception:
                LOGGER.exception('Failed speaking anticipation %s', item['id'])
        fired.append({**item, 'spoken': will_speak})
    return fired

def forest():
    with db.connect() as con:return [dict(r) for r in con.execute('SELECT * FROM mem_trees ORDER BY parent_id,id')]

def _drift(con,now):
    recent=now-timedelta(days=7)
    episodes=con.execute("SELECT id,content,valid_from FROM mem_neurons WHERE state='ACTIVE' AND kind='episode' AND julianday(valid_from) BETWEEN julianday(?) AND julianday(?)",(recent.isoformat(),now.isoformat())).fetchall()
    logs=con.execute("SELECT kind,value,created_at FROM health_logs WHERE julianday(created_at) BETWEEN julianday(?) AND julianday(?) AND value IS NOT NULL",(recent.isoformat(),now.isoformat())).fetchall()
    decayed=0
    for r in con.execute("SELECT * FROM mem_neurons WHERE state='ACTIVE' AND pinned=0 AND kind='fact'").fetchall():
        start=_date(r['valid_from']);text=r['content']
        contradiction=next((e for e in episodes if _date(e['valid_from'])>start and _conflict(text,e['content']) and (_keyword_overlap(text,e['content']) or re.search('住在|搬到|定居在',text))),None)
        trend=False
        for kind,pattern,threshold in [('sleep','早睡|睡足|睡眠充足|睡满',6),('exercise','每天运动|坚持锻炼',1)]:
            if re.search(pattern,text):
                values=[l['value'] for l in logs if l['kind']==kind and _date(l['created_at'])>start]
                trend=len(values)>=2 and sum(values)/len(values)<threshold
                if trend:break
        if now-start<=timedelta(days=14) and not contradiction and not trend:continue
        confidence=max(0,r['confidence']-(.2 if trend or contradiction else .1))
        con.execute('UPDATE mem_neurons SET confidence=?,activation=activation*.8 WHERE id=?',(confidence,r['id']))
        if confidence<.35 or contradiction:
            _retire(con,r,now.isoformat(),contradiction['id'] if contradiction else None)
        decayed+=1
    return decayed

def _partition(con,now):
    split=[]
    for root,domain in con.execute("SELECT t.id,t.domain FROM mem_trees t JOIN mem_neurons n ON n.tree_id=t.id WHERE t.parent_id IS NULL AND n.state='ACTIVE' GROUP BY t.id HAVING count(*)>40").fetchall():
        groups=defaultdict(list)
        for r in con.execute("SELECT id,tags FROM mem_neurons WHERE tree_id=? AND state='ACTIVE'",(root,)):
            for tag in _semantic(r):groups[tag].append((r['id'],))
        if not groups:continue
        tag=min(groups,key=lambda t:(-len(groups[t]),t));child=f'{root}:{tag}'
        if len(groups[tag])<8:continue
        if con.execute('INSERT OR IGNORE INTO mem_trees(id,name,domain,parent_id,updated_at) VALUES(?,?,?,?,?)',(child,tag,domain,root,now)).rowcount:
            con.executemany('UPDATE mem_neurons SET tree_id=? WHERE id=?',[(child,n) for n, in groups[tag]])
            con.execute('UPDATE mem_trees SET tree_version=tree_version+1 WHERE id=?',(root,))
            split.append(child)
    con.execute("""UPDATE mem_trees SET (weight,neuron_count)=(SELECT coalesce(avg(activation),0),count(*) FROM mem_neurons WHERE state='ACTIVE' AND tree_id=mem_trees.id),updated_at=?""",(now,))
    return split

def _habits(con,now):
    patterns={}
    for kind,count,avg in con.execute('SELECT kind,count(*),avg(value) FROM health_logs GROUP BY kind'):
        patterns['health:'+str(kind)]=('health',{'count': count,'average': avg})
    for category,count in con.execute("SELECT category,count(*) FROM reminders WHERE enabled=1 AND repeat NOT IN ('once','none','') GROUP BY category"):
        patterns['reminder:'+category]=('schedule',{'count': count})
    late=con.execute("SELECT count(*) FROM conversations WHERE substr(created_at,12,2)>='23' OR substr(created_at,12,2)<'05'").fetchone()[0]
    if late:patterns['late_night']=('health',{'count': late})
    con.executemany('''INSERT INTO habit_patterns(id,domain,pattern_key,pattern_json,updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(pattern_key) DO UPDATE SET pattern_json=excluded.pattern_json,updated_at=excluded.updated_at''',
    [(_id(),domain,key,_json(data),now) for key,(domain,data) in patterns.items()])
    return patterns

def _anticipate(client,patterns,reminders,memories,events,taboo):
    suggestions=[];used=False
    if 'late_night' in patterns:
        for r in reminders:
            if re.search(r'\b(?:0?[5-9]|10):[0-5]\d\b',str(r.get('nextAt') or r.get('at') or '')):
                suggestions.append({'title': '今晚早点休息，明早有'+r['title']});break
    if events and taboo:suggestions.append({'title': f'行程提醒：{events[0]}，注意{taboo[0]}'})
    if mr.router_status().get('deep',{}).get('configured'):
        try:
            result=mr.complete_json('Synthesize up to 3 cross-domain next-day anticipations. Return JSON {anticipations:[{title,spoken_prompt,trigger_type:"time_window",trigger_expr:{}}]}',_json({'habits': patterns,'reminders': reminders,'memories': memories,'events': events,'taboos': taboo}),slot='deep',client=client)
            used=isinstance(result,dict)
            suggestions.extend((_items(result,'anticipations') or _items(result,'triggers'))[:3])
        except Exception:
            LOGGER.exception('Optional deep synthesis failed')
    with db.connect() as con:
        return sum(_save_trigger(con,item,True) for item in suggestions),used

def run_sleep_consolidation(client=None):
    now=datetime.now(UTC);stamp=now.isoformat();backfilled=0
    with db.connect() as con:
        pending=con.execute('SELECT id,content FROM mem_neurons WHERE embedding IS NULL OR pending_consolidation=1').fetchall()
    if pending:
        vectors,model=mr.embed_texts([r['content'] for r in pending],client=client)
        with db.connect() as con:
            updates=[(mr.pack_vector(vec),model,row['id'],row['content']) for row,vec in zip(pending,vectors)]
            backfilled=con.executemany('UPDATE mem_neurons SET embedding=?,embed_model=?,pending_consolidation=0 WHERE id=? AND content=?',updates).rowcount
    with db.connect() as con:
        decayed=_drift(con,now)
        active=con.execute("SELECT * FROM mem_neurons WHERE state='ACTIVE' ORDER BY valid_from DESC").fetchall()
        con.executemany('UPDATE mem_neurons SET activation=? WHERE id=?',[(round(_activation(r,now),4),r['id']) for r in active])
        split=_partition(con,stamp)
        patterns=_habits(con,stamp)
        reminders=[dict(r) for r in con.execute("SELECT title,at,nextAt FROM reminders WHERE enabled=1 AND (nextAt IS NULL OR julianday(nextAt)>=julianday(?)) ORDER BY nextAt LIMIT 20",(stamp,))]
        memories=[dict(r) for r in con.execute("SELECT tree_id,content FROM mem_neurons WHERE state='ACTIVE' AND importance>=4 ORDER BY valid_from DESC LIMIT 20")]
        events=[r['content'] for r in active if (r['kind']=='episode' or re.search('出差|旅行|行程',r['content'])) and _date(r['valid_from'])>=now-timedelta(days=7) and not PAST.search(r['content'])][:10]
        taboo=[r['content'] for r in active if r['pinned']][:5]
    created,used=_anticipate(client,patterns,reminders,memories,events,taboo)
    _emit_memory_updated("consolidated", backfilled + decayed + len(split) + created)
    return {'backfilled': backfilled,'decayed': decayed,'split_trees': split,'habits_updated': len(patterns),'anticipations_created': created,'used_deep_model': used,'completed_at': _now()}

def forest_snapshot():
    with db.connect() as con:
        def records(sql):return [dict(r) for r in con.execute(sql)]
        summary=dict(con.execute("""SELECT
            (SELECT count(*) FROM mem_neurons WHERE state='ACTIVE') active_neurons,
            (SELECT count(*) FROM mem_neurons WHERE state='DORMANT') dormant_neurons,
            (SELECT count(*) FROM mem_fibers) total_fibers,
            (SELECT count(*) FROM mem_primed_capsules) primed_capsules,
            (SELECT count(*) FROM prospective_triggers WHERE status='pending') pending_triggers,
            (SELECT count(*) FROM habit_patterns) habit_patterns""").fetchone())
        neurons=records("SELECT id,tree_id,kind,content,summary,tags,importance,pinned,activation,confidence,recall_count,valid_from,state FROM mem_neurons WHERE state='ACTIVE' ORDER BY activation DESC LIMIT 40")
        dormant=records(_HISTORY+' LIMIT 15')
        for row in neurons+dormant:row['tags']=_tags(row['tags'])
        fibers=records("SELECT * FROM mem_fibers WHERE state='ACTIVE' ORDER BY weight DESC LIMIT 60")
        habits=records('SELECT * FROM habit_patterns')
    return {'trees': forest(),'summary': summary,'neurons': neurons,'dormant_neurons': dormant,'fibers': fibers,'anticipations': evaluate_proactive_triggers(),'habits': habits,'model_router': mr.router_status()}


def _sync_entities(con, nid, content, category, backfill=False):
    from memory.extractor import extract_core_anchor_updates
    from memory.profile import mirror_anchors
    updates = extract_core_anchor_updates(content)
    if backfill:
        city = con.execute("SELECT value FROM user_profile WHERE key='city'").fetchone()
        if city and city[0]:
            updates.pop("residence_city", None)
    mirror_anchors(con, updates)
    names = {str(v) for v in updates.values() if v}
    for match in re.finditer(r"(?:去|到|位于|住在|居住于|现居|公司位于)([一-龥A-Za-z·]{2,20})", content):
        from memory.extractor import clean_place
        place = clean_place(match[1])
        if place:
            names.add(place.rstrip('市区县'))
    names.update(re.findall(r"(?:对|不吃|不喝|爱吃|爱喝|喜欢吃|喜欢喝)([一-龥]{1,12}?)(?:过敏|[，。！]|$)", content))
    names.update(re.findall(r"昆明|曲靖|上海|北京|成都|广州|深圳|妈妈|爸爸|朋友|同事|花生|海鲜|牛奶|咖啡|高铁|自驾", content))
    names.update(re.findall(r"[A-Za-z][A-Za-z0-9_-]{2,}|[一-龥]{2,8}(?:公园|医院|车站|公司)", content))
    if category in {'taboo', 'preference', 'date', 'event'}:
        names.add(content[:40])
    con.execute("DELETE FROM mem_entity_links WHERE neuron_id=?", (nid,))
    mapping=weights.aliases(con)
    names.update(v for k,v in mapping.items() if k in content)
    names.update(re.findall('爷爷|奶奶|外婆|外公|姐姐|妹妹|弟弟|哥哥|女儿|儿子|妻子|老婆|丈夫|老公|公司',content))
    names.update(re.findall(r'(?:在|到|去|从|^)([一-龥]{2,7}?)(?:市|区|县|上班|出差|旅游|工作)',content))
    names.update(re.findall(r'(?:在|到|去|^)([一-龥A-Za-z]{2,14}?(?:大学|集团|银行|学校|科技|研究院|公司|医院))',content))
    names.update(re.findall(r'(?:忌口|不能吃|爱喝|不碰|对|忌|爱吃)([一-龥]{1,8}?)(?:过敏|[，。！]|$)',content))
    for name in {mapping.get(n,n) for n in names if n}:
        eid = uuid.uuid5(uuid.NAMESPACE_URL, name).hex
        con.execute("INSERT INTO mem_entities(id,name,entity_type,domain,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET updated_at=excluded.updated_at", (eid,name,'location' if name == updates.get('residence_city') else 'concept',_tree(content,category),_now()))
        con.execute("INSERT OR REPLACE INTO mem_entity_links(entity_id,neuron_id) VALUES((SELECT id FROM mem_entities WHERE name=?),?)", (name,nid))


def recall_by_entities(names: list[str], limit: int = 6):
    names = [str(n).strip() for n in names if str(n).strip()][:30]
    if not names:
        return []
    with db.connect() as con:
        mapping=weights.aliases(con)
        names.extend(weights.canonical(n,mapping) for n in names.copy())
        return [dict(r) for r in con.execute(
            "SELECT DISTINCT n.* FROM mem_entities e JOIN mem_entity_links l ON l.entity_id=e.id JOIN mem_neurons n ON n.id=l.neuron_id WHERE n.state='ACTIVE' AND (" + " OR ".join("e.name=? OR instr(?,e.name)>0" for _ in names) + ") ORDER BY n.importance DESC,n.recorded_at DESC LIMIT ?", [v for n in names for v in (n,n)] + [max(1,min(limit,50))])]
