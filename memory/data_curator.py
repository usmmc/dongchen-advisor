"""Offline diagnostics. Plan expensive comparisons before taking SQLite's writer lock."""
import math
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

from core import db
from memory import extractor, profile, temporal_parser, weights
from memory import model_router as mr
from memory import neuro_engine as ne


def issue(con,run_id,kind,ids,description,cause,action=None):
    now=ne._now()
    record={'id':ne._id(),'run_id':run_id,'issue_type':kind,'severity':'high' if kind in ('contradiction','recall_blind_spot') else 'medium','neuron_ids_json':ne._json(ids),'description':description,'root_cause':cause,'fix_action':action,'status':'resolved' if action else 'open','created_at':now,'resolved_at':now if action else None}
    con.execute('INSERT INTO mem_diagnostic_issues VALUES(?,?,?,?,?,?,?,?,?,?,?)',tuple(record.values()))
    return record


def _active(con):
    return [dict(r) for r in con.execute("SELECT n.*,coalesce(m.category,case when n.pinned then 'taboo' else n.kind end) category FROM mem_neurons n LEFT JOIN memories m ON m.id=n.legacy_memory_id WHERE n.state='ACTIVE' ORDER BY n.recorded_at,n.confidence,n.rowid")]


def _plan(rows):
    kept={}
    for r in rows:
        text=r['content']
        norm=re.sub('[^一-龥a-z0-9]','',text.lower())
        if r['source']=='auto' and not r['pinned'] and (temporal_parser.is_query_or_question(text) or len(norm)<2 or re.fullmatch('(?:可能(?:会)?|也许|大概|不确定|不知道|不清楚|似乎|应该|随便|好像|然后|那个|谢谢|是的|的了|我觉得|我认为|maybe|notsure|idk)(?:吧|呢|吗|啦|呀|是|)*|嗯+|啊+|哦+|哈哈+|[吧吗呢的了]+',norm) or re.search('吗[？?]?$|[？?]$',text)):
            yield 'noisy_extraction',r,None
            continue
        r.update(norm=norm,keys=ne._index_keywords(norm),vec=mr.unpack_vector(r['embedding']))
        for old in list(kept.values()):
            a,b=old['norm'],norm
            same=old['tree_id']==r['tree_id'] and old['category']==r['category']
            overlap=len(old['keys']&r['keys'])/max(1,len(old['keys']|r['keys']))
            duplicate=same and (a==b or (min(len(a),len(b))>=4 and (a in b or b in a) and not re.search('不|没|取消|改期',a.replace(b,'')+b.replace(a,'')) and r['kind']!='episode') or (overlap>=.65 and mr.cosine_similarity(old['vec'],r['vec'])>=.88))
            if duplicate:
                richer,other=sorted([old,r],key=lambda x:(x['source']=='manual',len(x['norm']),x['importance']),reverse=True)
                yield 'near_duplicate',other,richer
                if other is r:break
                del kept[old['id']]
            elif ne._conflict(old['content'],text) and (not re.search('改期|改签|取消',text) or any(t in text and t in old['content'] for t in ('预约','出差','体检','旅行'))):
                yield 'contradiction',old,r
                del kept[old['id']]
        else:kept[r['id']]=r


def _aliases(con,now):
    names=dict(con.execute('SELECT name,id FROM mem_entities'))
    mapping=weights.aliases(con)
    mapping.update({k:k[:-1] for k in names if k.endswith(('市','县','区')) and k[:-1] in names})
    changed=[]
    for alias,base in mapping.items():
        if not alias or alias==base:continue
        inserted=con.execute('INSERT OR IGNORE INTO mem_entity_aliases(alias,canonical_name,updated_at) VALUES(?,?,?)',(alias,base,now)).rowcount
        if alias in names:
            con.execute('INSERT OR IGNORE INTO mem_entities(id,name,updated_at) VALUES(?,?,?)',(ne._id(),base,now))
            con.execute('INSERT OR IGNORE INTO mem_entity_links SELECT e.id,l.neuron_id,l.role,l.weight FROM mem_entities e,mem_entity_links l WHERE e.name=? AND l.entity_id=?',(base,names[alias]))
            con.execute('DELETE FROM mem_entity_links WHERE entity_id=?',(names[alias],))
            con.execute('DELETE FROM mem_entities WHERE id=?',(names[alias],))
        if inserted or alias in names:changed.append(alias)
    return changed


def _refresh():
    with db.connect() as con: rows=_active(con)
    df=Counter(t for r in rows for t in ne._index_keywords(r['content']))
    now=ne._now()
    stats=[(t,d,1+math.log((len(rows)+1)/(d+1)),now) for t,d in df.items()]
    with db.connect() as con:
        con.execute('DELETE FROM mem_idf_stats')
        con.executemany('INSERT INTO mem_idf_stats VALUES(?,?,?,?)',stats)
        con.execute("UPDATE mem_trees SET (neuron_count,weight)=(SELECT count(*),coalesce(avg(importance)/3,1) FROM mem_neurons WHERE state='ACTIVE' AND tree_id=mem_trees.id),updated_at=?",(now,))
    weights.invalidate_cache()
    return len(df)


def discover_and_repair(run_id=None,*,dry_run=False,allow_remote_embed=False):
    if dry_run:
        with TemporaryDirectory() as root:
            path=Path(root)/'preview.db'
            with db.connect() as src,sqlite3.connect(path) as dst:src.backup(dst)
            dst.close()
            with db.isolated(path): report=discover_and_repair(run_id)
            for item in report['issues']:item.update(status='open',resolved_at=None,fix_action=None)
            return dict(report,issues_fixed=0,crystallized=0,reprimed=0)
    now=ne._now()
    issues=[]
    def log(kind,ids,cause,action):
        issues.append(issue(con,run_id,kind,ids,cause,cause,action))
    with db.connect() as con:rows=_active(con)
    for row in rows:
        if row['category'] not in ('event', 'episode', 'date'):
            continue
        from datetime import datetime
        try:
            ref = datetime.fromisoformat(row['recorded_at'])
        except ValueError:
            continue
        events = temporal_parser.extract_atomic_schedule_events(row['content'], ref)
        if len(events) >= 2:
            ne.save_structured_events(events, ref, ignore_neuron_ids={row['id']})
            with db.connect() as con:
                ne._retire(con, row, now)
                con.execute('DELETE FROM memories WHERE id=?', (row['legacy_memory_id'],))
                con.execute("UPDATE prospective_triggers SET status='dismissed' WHERE neuron_id=?", (row['id'],))
                log('compound_schedule', [row['id']], row['content'], 'split atomic events')
    with db.connect() as con:rows=_active(con)
    plan=list(_plan(rows))
    stale=[r for r in rows if len(r['embedding'] or b'')!=4*mr.LOCAL_DIM]
    texts=[r['content'] for r in stale]
    vectors,model=mr.embed_texts(texts) if texts and allow_remote_embed else ([mr.local_vector(t) for t in texts],mr.LOCAL_MODEL)
    with db.connect() as con:
        changed=_aliases(con,now)
        if changed:log('entity_alias',[],','.join(changed),'canonicalized links')
        for r,v in zip(stale,vectors,strict=True):
            if con.execute("UPDATE mem_neurons SET embedding=?,embed_model=? WHERE id=? AND content=? AND state='ACTIVE'",(mr.pack_vector(v),model,r['id'],r['content'])).rowcount:log('stale_artifact',[r['id']],'invalid embedding','re-embedded')
    for kind,old,new in plan:
        with db.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            if not all(con.execute("SELECT 1 FROM mem_neurons WHERE id=? AND state='ACTIVE' AND content=?",(r['id'],r['content'])).fetchone() for r in (old,new) if r):continue
            ids=[old['id']]
            if new:ids.append(new['id'])
            ne._retire(con,old,now,new and new['id'])
            if kind == 'noisy_extraction':
                con.execute('DELETE FROM memories WHERE id=?', (old['legacy_memory_id'],))
                con.execute("UPDATE prospective_triggers SET status='dismissed' WHERE neuron_id=?", (old['id'],))
            if kind=='near_duplicate':
                cur=con.execute('SELECT * FROM mem_neurons WHERE id=?',(new['id'],)).fetchone()
                tags=ne._json(sorted(ne._semantic(cur)|ne._semantic(old)))
                imp=min(5,max(cur['importance'],old['importance'])+1)
                con.execute('UPDATE mem_neurons SET tags=?,importance=?,recall_count=recall_count+? WHERE id=?',(tags,imp,old['recall_count']+1,new['id']))
                con.execute('UPDATE memories SET tags=?,importance=? WHERE id=?',(tags,imp,new['legacy_memory_id']))
                con.execute('DELETE FROM memories WHERE id=?',(old['legacy_memory_id'],))
            if kind=='contradiction':
                updates=extractor.extract_core_anchor_updates(new['content'].replace('搬到','住在'))
                if 'residence_city' in updates:updates['residence_city']=weights.resolve_entity_alias(con,updates['residence_city'])
                profile.mirror_anchors(con,updates)
            log(kind,ids,old['content'],'merged' if kind=='near_duplicate' else 'retired')
    with db.connect() as con:
        rows=_active(con)
        expired=con.execute("DELETE FROM mem_primed_capsules WHERE expires_at<=? OR NOT EXISTS(SELECT 1 FROM mem_trees t JOIN mem_neurons n ON n.id=anchor_neuron_id WHERE t.id=mem_primed_capsules.tree_id AND t.tree_version=mem_primed_capsules.tree_version AND n.state='ACTIVE') RETURNING anchor_neuron_id",(now,)).fetchall()
        if expired:log('stale_artifact',[x[0] for x in expired],'expired capsule','evicted')
        connected={v for edge in con.execute("SELECT src_id,dst_id FROM mem_fibers WHERE state='ACTIVE'") for v in edge}
        primed={x[0] for x in con.execute('SELECT anchor_neuron_id FROM mem_primed_capsules')}
    groups=defaultdict(list)
    keys={r['id']:ne._index_keywords(r['content'])|ne._semantic(r) for r in rows}
    with db.connect() as con:
        for nid,name in con.execute('SELECT neuron_id,name FROM mem_entity_links JOIN mem_entities ON entity_id=id'):
            if nid in keys:keys[nid].add(name)
    for r in rows:
        nid=r['id']
        if r['kind']=='episode':
            with db.connect() as con: entities={x[0] for x in con.execute('SELECT name FROM mem_entities JOIN mem_entity_links ON entity_id=id WHERE neuron_id=?',(nid,))}
            for tag in sorted(ne._semantic(r)|entities):
                if tag.startswith(('date:','time:')) or tag in {'日程','auto','manual','早上','上午','中午','下午','傍晚','晚上','明天','今天','后天'}:
                    continue
                groups[r['tree_id'],tag].append(nid)
        if r['importance']>=3 and nid not in connected:
            neighbor=max((o for o in rows if o['id']!=nid),key=lambda o:(len(keys[nid]&keys[o['id']]),o['tree_id']==r['tree_id'],mr.cosine_similarity(mr.unpack_vector(r['embedding']),mr.unpack_vector(o['embedding']))),default=None)
            with db.connect() as con:
                ne._sync_entities(con,nid,r['content'],r['category'],backfill=True)
                if neighbor:ne._associate(con,nid,neighbor['id'],now)
                log('orphan_neuron',[nid],'no active fibers','associated' if neighbor else None)
    count=0
    seen=set()
    for (domain,tag),ids in groups.items():
        if len(ids)<3 or tuple(ids) in seen:continue
        seen.add(tuple(ids))
        text=f'多次记录的日常习惯：{tag}'
        embedded=([mr.local_vector(text)],mr.LOCAL_MODEL)
        with db.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            found=con.execute("SELECT id FROM mem_neurons WHERE source='crystallized' AND content=? AND tree_id=?",(text,domain)).fetchone()
            if not found:
                anchor=ne._put(con,text,'fact',[tag],4,'crystallized',embedded=embedded,backfill=True)
                con.execute('UPDATE mem_neurons SET tree_id=? WHERE id=?',(domain,anchor))
                count+=1
                log('episodic_crystallization',ids,'recurring '+tag,'distilled '+anchor)
            else:anchor=found[0]
            con.executemany("INSERT OR IGNORE INTO mem_fibers(id,src_id,dst_id,fiber_type,relation,valid_from,recorded_at) VALUES(?,?,?,'HIERARCHY','summarizes',?,?)",[(ne._id(),anchor,i,now,now) for i in ids])
    reprimed=sum(bool(ne.prime_neuron_locally(r['id'])) for r in rows if r['id'] not in primed and (r['importance']>=4 or r['pinned']))
    return {'issues_found':len(issues),'issues_fixed':sum(i['status']=='resolved' for i in issues),'by_type':dict(Counter(i['issue_type'] for i in issues)),'idf_terms':_refresh(),'crystallized':count,'reprimed':reprimed,'issues':issues}
