"""Shared scoring priors and versioned SQLite snapshots."""
import json
import re
from copy import deepcopy
from datetime import UTC, datetime
from threading import RLock

from core import db

FEATURE_NAMES=('idf_lexical','vec_sim','ppr_flow','entity_hit','capsule_hit','recency_decay','importance_norm','pinned_flag','domain_match','recall_affinity')
DEFAULT_WEIGHTS=dict(zip(FEATURE_NAMES,(1.25,.9,.32,1.05,.17,.06,.16,.55,.28,.07),strict=True))
DEFAULT_ROUTING_BIAS={'food':{'lifestyle':1.6,'health':1.5},'travel':{'schedule':1.6,'family':1.3,'health':1.3,'work':1.2},'health':{'health':1.7},'work':{'work':1.6,'schedule':1.3},'family':{'family':1.6,'schedule':1.3},'shopping':{'lifestyle':1.6},'schedule':{'schedule':1.6,'work':1.3}}
ALIASES={'春城':'昆明','魔都':'上海','帝都':'北京','蓉城':'成都','羊城':'广州','鹏城':'深圳','我妈':'妈妈','老妈':'妈妈','母亲':'妈妈','我爸':'爸爸','老爸':'爸爸','父亲':'爸爸','单位':'公司','办公地点':'公司','媳妇':'老婆','爱人':'老婆','太太':'老婆'}
_lock=RLock()
_cache={}

def invalidate_cache(path=None):
    with _lock:
        if path is None:
            _cache.clear()
        else:
            for key in list(_cache):
                if path in key:
                    _cache.pop(key,None)

def defaults():
    return {'version':0,'weights':DEFAULT_WEIGHTS.copy(),'intent_weights':{},'routing_bias':deepcopy(DEFAULT_ROUTING_BIAS),'pruning_threshold':.06,'hop2_decay':.55}

def get_active_bundle():
    with db.connect() as con, _lock:
        row=con.execute('SELECT * FROM mem_learned_weights WHERE is_active=1 AND intent="global"').fetchone()
        if not row:return defaults()
        key=(db.current_path(),row['version'],row['created_at'])
        if key not in _cache:
            data=json.loads(row['weights_json'])
            _cache[key]={'version':row['version'],'weights':data.get('weights',data),'intent_weights':data.get('intent_weights',{}),'routing_bias':json.loads(row['routing_bias_json']),'pruning_threshold':row['pruning_threshold'],'hop2_decay':row['hop2_decay']}
        return deepcopy(_cache[key])

def score_features(features,bundle,intent):
    w=bundle.get('intent_weights',{}).get(intent,{})
    score=0.0
    for key,prior in DEFAULT_WEIGHTS.items():
        weight=w.get(key,bundle['weights'].get(key,prior))
        if key=='pinned_flag' and intent not in {'food','health'}:
            weight*=0.08
        score+=features.get(key,0)*weight
    return score

def activate_weight_version(con,version):
    if not con.execute('SELECT 1 FROM mem_learned_weights WHERE version=?',(version,)).fetchone():raise ValueError('Unknown weight version')
    con.execute('UPDATE mem_learned_weights SET is_active=0 WHERE is_active=1')
    con.execute('UPDATE mem_learned_weights SET is_active=1 WHERE version=?',(version,))
    invalidate_cache()
    return version

def save_weight_bundle(con,bundle,eval_metrics=None,notes='',activate=False):
    data={k:bundle[k] for k in ('weights','intent_weights')}
    version=con.execute('INSERT INTO mem_learned_weights(weights_json,routing_bias_json,pruning_threshold,hop2_decay,eval_metrics_json,notes,created_at) VALUES(?,?,?,?,?,?,?)',(json.dumps(data),json.dumps(bundle['routing_bias']),bundle['pruning_threshold'],bundle['hop2_decay'],json.dumps(eval_metrics),notes,datetime.now(UTC).isoformat())).lastrowid
    if activate:activate_weight_version(con,version)
    return version

def get_idf_map(con):
    with _lock:
        key=('idf',db.current_path())
        if key not in _cache:_cache[key]=dict(con.execute('SELECT term,idf FROM mem_idf_stats'))
        return _cache[key]

def aliases(con):
    return ALIASES|dict(con.execute('SELECT alias,canonical_name FROM mem_entity_aliases'))

def canonical(text,mapping):
    return re.sub('|'.join(map(re.escape,sorted(mapping,key=len,reverse=True))),lambda m:mapping[m[0]],text)

def resolve_entity_alias(con,name):
    mapping=aliases(con)
    if name in mapping:return mapping[name]
    if name.endswith(('市','区','县')):
        base=name[:-1]
        if con.execute('SELECT 1 FROM mem_entities WHERE name=?',(base,)).fetchone():return base
    return name
