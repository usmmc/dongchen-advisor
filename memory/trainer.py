"""Asynchronous telemetry harvesting and conservative learned-weight promotion."""
import json
import math
import re
import threading
import uuid
from copy import deepcopy

from core import config, db
from memory import data_curator, evaluator, weights
from memory import neuro_engine as ne

_cycle_lock=threading.Lock()
_CORRECTION=re.compile('不是|不对|我说过|我明明|我住|我过敏|不吃|弄错了|忘了')
_CONFIRM=re.compile('对|没错|是的|就这个|谢谢|好的|继续|从这里|这个城市|这道菜')

def _j(x):return json.dumps(x,ensure_ascii=False)
def _features(candidate):return candidate.get('features',{}) if isinstance(candidate,dict) else {}

def _hebbian(ids,positive=True):
    if not ids:return
    delta=.025 if positive else -.05
    with db.connect() as con:
        con.executemany('UPDATE mem_fibers SET weight=max(.05,min(1.5,weight+?)),hit_count=hit_count+?,last_used_at=? WHERE src_id=? OR dst_id=?',[(delta,int(positive),ne._now(),nid,nid) for nid in ids])

def _online_update(pos,neg,intent):
    if not pos or not neg:return
    bundle=weights.get_active_bundle();w=bundle['weights'];rate=.025;diff={k:pos.get(k,0)-neg.get(k,0) for k in weights.FEATURE_NAMES};margin=sum(w[k]*diff[k] for k in diff);grad=1/(1+math.exp(max(-30,min(30,margin))))
    updated={k:max(-1,min(3,w[k]+rate*(grad*diff[k]-.01*(w[k]-weights.DEFAULT_WEIGHTS[k])))) for k in w}
    updated['pinned_flag']=max(.45,updated['pinned_flag'])
    bundle['weights']=updated
    with db.connect() as con:
        version=weights.save_weight_bundle(con,bundle,notes='online micro-update')
        weights.activate_weight_version(con,version)

def record_chat_episode(session_id,query,reply_text,context):
    meta=context.get('recall_episode_meta') or {}
    candidates=meta.get('candidate_features') or []
    selected=meta.get('selected_ids') or [m.get('id') for m in context.get('memories',[])[:8]]
    ids=[i for i in selected if i]
    now=ne._now();reward=None;source=None;positive=negative=None;hebbian_ids=ids;grounded_ids=[];distractor_ids=[];episode_id=uuid.uuid4().hex
    with db.connect() as con:
        previous=con.execute('SELECT * FROM mem_recall_episodes WHERE session_id=? ORDER BY created_at DESC LIMIT 1',(session_id,)).fetchone()
        if previous and _CORRECTION.search(query or ''):
            reward=-1.;source='user_correction'
            con.execute("UPDATE mem_recall_episodes SET reward=-1,feedback_source='user_correction' WHERE id=?",(previous['id'],))
            try:hebbian_ids=json.loads(previous['selected_ids_json'])
            except (ValueError,TypeError):hebbian_ids=ids
            try:positive=json.loads(previous['candidate_features_json'])[0]['features']
            except (ValueError,TypeError,IndexError,KeyError):pass
            if candidates:negative=_features(candidates[0])
        elif previous and _CONFIRM.search(query or ''):
            reward=.75;source='continuation'
            con.execute("UPDATE mem_recall_episodes SET reward=.75,feedback_source='continuation' WHERE id=?",(previous['id'],))
            try:
                hebbian_ids=json.loads(previous['selected_ids_json'])
                previous_candidates=json.loads(previous['candidate_features_json'])
                positive=next((_features(c) for c in previous_candidates if c.get('id') in hebbian_ids),None)
                negative=next((_features(c) for c in candidates if c.get('id') not in ids),None)
                negative=negative or (_features(candidates[-1]) if candidates else None)
            except (ValueError,TypeError):hebbian_ids=ids
        cited=ne._index_keywords(reply_text.lower())
        if candidates:
            matching=[c for c in candidates if cited & ne._index_keywords(c.get('content',''))]
            grounded_ids=[c['id'] for c in matching if c.get('id') in ids]
            distractor_ids=[nid for nid in ids if nid not in grounded_ids]
            positive=_features(matching[0]) if matching else positive
            negative=next((_features(c) for c in candidates if c not in matching),negative)
            if matching and reward is None:reward=.25;source='reply_grounding'
            elif not matching and reward is None:reward=-.06;source='reply_distractor'
        con.execute('INSERT INTO mem_recall_episodes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',(episode_id,session_id,str(meta.get('query') or query),str(meta.get('intent') or context.get('steering_intent') or 'general'),meta.get('rewritten_query'),_j(candidates[:24]),_j(ids),_j(meta.get('inferred_slots') or context.get('inferred_slots') or {}),str(reply_text)[:500],reward,source,now))
    if positive and negative:_online_update(positive,negative,str(meta.get('intent') or 'general'))
    if source=='continuation':_hebbian(hebbian_ids,True)
    elif source=='user_correction':_hebbian(hebbian_ids,False)
    elif source in {'reply_grounding','reply_distractor'}:
        _hebbian(grounded_ids,True)
        _hebbian(distractor_ids,False)
    return {'episode_id':episode_id,'reward':reward,'feedback_source':source}

def _pairs_from_episodes(limit=250):
    pairs=[]
    with db.connect() as con:rows=con.execute('SELECT candidate_features_json,reward,intent FROM mem_recall_episodes WHERE reward IS NOT NULL ORDER BY created_at DESC LIMIT ?',(limit,)).fetchall()
    for row in rows:
        try:candidates=json.loads(row['candidate_features_json'])
        except (ValueError,TypeError):continue
        if len(candidates)<2:continue
        pos=_features(candidates[0]);neg=_features(candidates[-1])
        if row['reward']>0:pairs.append((pos,neg,row['intent']))
        else:pairs.append((neg,pos,row['intent']))
    return pairs

def _optimize(bundle,pairs,epochs):
    w=bundle['weights'].copy();lr=.035/max(1,epochs**.5)
    accum={k:1e-8 for k in w}
    for _ in range(epochs):
        grad={k:0. for k in w};count=0
        for pos,neg,_intent in pairs:
            d={k:pos.get(k,0)-neg.get(k,0) for k in w};margin=sum(w[k]*d[k] for k in w);g=1/(1+math.exp(max(-30,min(30,margin))))
            for k in w:grad[k]+=g*d[k]-.04*(w[k]-weights.DEFAULT_WEIGHTS[k])
            count+=1
        if count:
            for k in w:
                gradient=grad[k]/count
                accum[k]+=gradient*gradient
                w[k]=max(-1.,min(2.,w[k]+lr*gradient/math.sqrt(accum[k])))
    w['pinned_flag']=max(.45,w['pinned_flag']);bundle['weights']=w
    return bundle


def _coordinate_refine(bundle,metrics,steps):
    best=deepcopy(bundle);best_metrics=metrics
    if steps<=0:return best,best_metrics
    candidates=[]
    for delta in (.015,.03)[:steps]:
        for sign in (-1,1):
            trial=deepcopy(best);trial['pruning_threshold']=max(.01,min(.2,bundle['pruning_threshold']+sign*delta));candidates.append(trial)
            trial=deepcopy(best);trial['hop2_decay']=max(.1,min(.9,bundle['hop2_decay']+sign*delta*2));candidates.append(trial)
            trial=deepcopy(best);routes=trial['routing_bias'].setdefault('travel',{});routes['schedule']=max(.8,min(2.2,routes.get('schedule',1.6)+sign*delta*4));candidates.append(trial)
    for trial in candidates:
        candidate_metrics=evaluator.evaluate_benchmark(trial)
        if candidate_metrics['taboo_safety_rate']>=1.0 and candidate_metrics['composite_score']>best_metrics['composite_score']:
            best,best_metrics=trial,candidate_metrics
    return best,best_metrics

def run_autonomous_training_cycle(mode='auto',intensity=None,epochs=None,allow_remote_embed=False):
    if not _cycle_lock.acquire(blocking=False):return {'status':'coalesced','promoted':False}
    run_id=uuid.uuid4().hex;started=ne._now();intensity=intensity or config.value('MEMORY_TRAIN_INTENSITY','high');epoch_count=epochs or {'high':10,'balanced':5,'eco':3}.get(intensity,10)
    try:
        with db.connect() as con:con.execute('INSERT INTO mem_training_runs(id,mode,status,epochs,started_at) VALUES(?,?,?,?,?)',(run_id,mode,'running',epoch_count,started))
        curation=data_curator.discover_and_repair(run_id=run_id,allow_remote_embed=allow_remote_embed)
        before_bundle=weights.get_active_bundle();before=evaluator.evaluate_benchmark(before_bundle);live_before=evaluator.evaluate_live_self_probes(before_bundle,run_id,True)
        pairs=_pairs_from_episodes()
        pairs.extend(live_before['hard_negative_pairs'])
        pairs.extend(evaluator.golden_training_pairs(before_bundle))
        candidate=_optimize(before_bundle.copy()|{'weights':before_bundle['weights'].copy()},pairs,epoch_count)
        after=evaluator.evaluate_benchmark(candidate)
        if after['composite_score']<before['composite_score']:
            candidate=deepcopy(before_bundle)
            after=before
        refine_steps={'high':2,'balanced':1,'eco':0}.get(intensity,2)
        candidate,after=_coordinate_refine(candidate,after,refine_steps)
        for blind in live_before['blind_spots']:
            nid=blind['neuron_id']
            with db.connect() as con:row=con.execute("SELECT * FROM mem_neurons WHERE id=? AND state='ACTIVE'",(nid,)).fetchone()
            if row:
                with db.connect() as con:ne._sync_entities(con,nid,row['content'],row['kind'],backfill=True)
                ne.prime_neuron_locally(nid)
        live_after=evaluator.evaluate_live_self_probes(candidate)
        decreased=len(live_after['blind_spots'])<len(live_before['blind_spots'])
        fixed=max(0,len(live_before['blind_spots'])-len(live_after['blind_spots']))
        after_ids={item['neuron_id'] for item in live_after['blind_spots']}
        with db.connect() as con:
            for blind in live_before['blind_spots']:
                if blind['neuron_id'] not in after_ids:
                    con.execute("UPDATE mem_diagnostic_issues SET status='resolved',fix_action='entity sync and capsule re-prime',resolved_at=? WHERE run_id=? AND issue_type='recall_blind_spot' AND neuron_ids_json=? AND status='open'",(ne._now(),run_id,_j([blind['neuron_id']])))
        first=before_bundle['version']==0
        promote=after['taboo_safety_rate']>=1.0 and after['composite_score']>=before['composite_score'] and (after['composite_score']>before['composite_score'] or decreased or first)
        version=before_bundle['version']
        if promote:
            with db.connect() as con:
                con.execute('BEGIN IMMEDIATE');version=weights.save_weight_bundle(con,candidate,after,'autonomous '+intensity);weights.activate_weight_version(con,version)
        result={'id':run_id,'status':'completed','mode':mode,'intensity':intensity,'epochs':epoch_count,'issues_found':curation['issues_found']+len(live_before['blind_spots']),'issues_fixed':curation['issues_fixed']+fixed,'before_metrics':before,'after_metrics':after,'live_before':live_before,'live_after':live_after,'promoted':bool(promote),'weight_version':version,'blind_spots_fixed':fixed,'episodes_used':len(pairs),'summary':'promoted' if promote else 'candidate rejected by shadow gate'}
        with db.connect() as con:con.execute('UPDATE mem_training_runs SET status=?,issues_found=?,issues_fixed=?,episodes_used=?,before_metrics_json=?,after_metrics_json=?,promoted=?,weight_version=?,summary=?,completed_at=? WHERE id=?',('completed',result['issues_found'],result['issues_fixed'],len(pairs),_j(before),_j(after),int(promote),version,result['summary'],ne._now(),run_id))
        ne._emit_training_updated(result)
        return result
    except Exception as exc:
        with db.connect() as con:con.execute('UPDATE mem_training_runs SET status="failed",summary=?,completed_at=? WHERE id=?',(str(exc),ne._now(),run_id))
        raise
    finally:_cycle_lock.release()

def rollback_weights(version=None,run_id=None):
    with db.connect() as con:
        current=con.execute('SELECT version FROM mem_learned_weights WHERE is_active=1').fetchone();old=current[0] if current else None
        if run_id:
            row=con.execute('SELECT weight_version FROM mem_training_runs WHERE id=? AND promoted=1',(run_id,)).fetchone();version=row[0] if row else None
        if version is None:version=con.execute('SELECT version FROM mem_learned_weights WHERE is_active=0 AND version<? ORDER BY version DESC LIMIT 1',(old or 2147483647,)).fetchone()
        elif not isinstance(version,int):version=int(version)
        if hasattr(version,'__getitem__'):version=version[0]
        if version is None:raise ValueError('No previous weight version')
        con.execute('BEGIN IMMEDIATE');weights.activate_weight_version(con,version)
        if run_id:con.execute('UPDATE mem_training_runs SET rolled_back_from=? WHERE id=?',(old,run_id))
    return {'ok':True,'version':version,'rolled_back_from':old}

def training_status(limit=10):
    bundle=weights.get_active_bundle()
    with db.connect() as con:
        runs=[dict(r) for r in con.execute('SELECT * FROM mem_training_runs ORDER BY started_at DESC LIMIT ?',(max(1,min(100,limit)),))]
        issues=[dict(r) for r in con.execute('SELECT * FROM mem_diagnostic_issues ORDER BY created_at DESC LIMIT ?',(max(1,min(100,limit*3)),))]
        counts=dict(con.execute('SELECT issue_type,count(*) FROM mem_diagnostic_issues GROUP BY issue_type'))
    return {'active_bundle':bundle,'latest_run':runs[0] if runs else None,'runs':runs,'issues':issues,'issue_counts':counts,'latest_benchmark':evaluator.evaluate_benchmark(bundle),'latest_live_probes':evaluator.evaluate_live_self_probes(bundle)}
