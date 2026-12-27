import pytest
from fastapi.testclient import TestClient

from core import db
from core.main import app
from memory import associator, data_curator, evaluator, trainer, weights
from memory import model_router as mr
from memory import neuro_engine as ne


@pytest.fixture
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, 'PATH', tmp_path / 'v050.db')
    db.init()
    weights.invalidate_cache()
    return db.PATH


def test_all_curator_anomaly_classes(isolated):
    old=ne.ingest_fact('我住在上海','fact',importance=4)
    ne.ingest_fact('我现在住在昆明','fact',importance=5)
    with db.connect() as con:
        con.execute("UPDATE mem_neurons SET state='ACTIVE',valid_until=NULL,superseded_by=NULL WHERE id=?",(old['id'],))
    ne.ingest_fact('我平时喜欢喝绿茶','preference',['饮品'],3)
    ne.ingest_fact('我平时喜欢喝绿茶啊','preference',['饮品'],3)
    noisy=ne.ingest_fact('可能吧','fact',importance=1)
    stale=ne.ingest_fact('我过敏于虾','taboo',['虾'],5)
    orphan=ne.ingest_fact('重要的远程记忆锚点','fact',['特殊实体'],5)
    episodes=[]
    for text in ('今天散步','昨天散步','前天散步'):
        episodes.append(ne.ingest_fact(text,'episode',['散步习惯'],3))
    with db.connect() as con:
        con.execute('DELETE FROM mem_fibers WHERE src_id=? OR dst_id=?',(orphan['id'],orphan['id']))
        con.execute('UPDATE mem_neurons SET embedding=NULL WHERE id=?',(stale['id'],))
    report=data_curator.discover_and_repair('run-test')
    found={item['issue_type'] for item in report['issues']}
    assert {'contradiction','near_duplicate','entity_alias','orphan_neuron','noisy_extraction','stale_artifact','episodic_crystallization'}<=found
    with db.connect() as con:
        assert con.execute('SELECT state FROM mem_neurons WHERE id=?',(old['id'],)).fetchone()[0]=='DORMANT'
        assert con.execute('SELECT state FROM mem_neurons WHERE id=?',(noisy['id'],)).fetchone()[0]=='DORMANT'
        assert con.execute('SELECT length(embedding) FROM mem_neurons WHERE id=?',(stale['id'],)).fetchone()[0]==4*mr.LOCAL_DIM
        assert con.execute("SELECT count(*) FROM mem_neurons WHERE source='crystallized'").fetchone()[0]>=1
        assert con.execute('SELECT count(*) FROM mem_fibers WHERE src_id=? OR dst_id=?',(orphan['id'],orphan['id'])).fetchone()[0]>0


def test_alias_recall_and_associator(isolated):
    home=ne.ingest_fact('我居住在昆明','fact',['昆明'],5)
    mom=ne.ingest_fact('我妈妈平时喜欢散步','preference',['妈妈'],3)
    with db.connect() as con:
        data_curator._aliases(con,ne._now())
    assert home['id'] in {r['id'] for r in ne.recall_by_entities(['春城'])}
    assert mom['id'] in {r['id'] for r in ne.recall_by_entities(['我妈'])}
    result=associator.resolve_associations('周末想去大理玩',{'city':'春城','notes':{}},[{'content':'我住在春城','recorded_at':'2026-01-01','category':'fact'}])
    assert result['inferred_slots']['origin']=='昆明'


def test_golden_benchmark_is_isolated_and_safety_gated(isolated):
    before=ne.ingest_fact('本地真实数据库标记','fact',importance=3)
    with db.connect() as con: count=con.execute('SELECT count(*) FROM mem_neurons').fetchone()[0]
    metrics=evaluator.evaluate_benchmark()
    with db.connect() as con:
        assert con.execute('SELECT count(*) FROM mem_neurons').fetchone()[0]==count
        assert con.execute('SELECT 1 FROM mem_neurons WHERE id=?',(before['id'],)).fetchone()
    assert metrics['total_cases']==64
    assert metrics['recall_at_5']>=.70
    assert metrics['mrr']>=.55
    assert metrics['implicit_slot_acc']>=.8
    assert metrics['taboo_safety_rate']==1.0


def test_shadow_cycle_and_rollback(isolated):
    anchor=ne.ingest_fact('我对花生过敏不能吃花生','taboo',['花生'],5)
    result=trainer.run_autonomous_training_cycle(epochs=2,intensity='high')
    assert result['status']=='completed'
    assert result['promoted'] is True
    assert result['weight_version']>0
    with db.connect() as con:
        newer=weights.save_weight_bundle(con,weights.defaults(),notes='new version')
        weights.activate_weight_version(con,newer)
    rolled=trainer.rollback_weights()
    assert rolled['version']==result['weight_version']
    assert weights.get_active_bundle()['version']==result['weight_version']
    assert anchor['id']


def test_episode_feedback_and_fiber_plasticity(isolated):
    a=ne.ingest_fact('我住在昆明','fact',['昆明'],4)
    b=ne.ingest_fact('我喜欢吃米线','preference',['米线'],3)
    with db.connect() as con:
        ne._associate(con,a['id'],b['id'],ne._now())
        before=con.execute('SELECT weight FROM mem_fibers WHERE src_id=? AND dst_id=?',(a['id'],b['id'])).fetchone()[0]
    candidate=[{'id':a['id'],'content':'我住在昆明','features':dict(weights.DEFAULT_WEIGHTS)},{'id':b['id'],'content':'我喜欢吃米线','features':{k:0 for k in weights.FEATURE_NAMES}}]
    ctx={'recall_episode_meta':{'query':'昆明','intent':'general','candidate_features':candidate,'selected_ids':[a['id']],'inferred_slots':{}}}
    trainer.record_chat_episode('s','昆明天气怎么样','你住在昆明。',ctx)
    trainer.record_chat_episode('s','不对，我不是说住昆明吗','好的，抱歉。',ctx)
    with db.connect() as con:
        row=con.execute("SELECT reward,feedback_source FROM mem_recall_episodes WHERE session_id='s' ORDER BY created_at DESC LIMIT 1 OFFSET 1").fetchone()
        assert row['reward']==-1 and row['feedback_source']=='user_correction'
        after=con.execute('SELECT weight FROM mem_fibers WHERE src_id=? AND dst_id=?',(a['id'],b['id'])).fetchone()[0]
    assert after<before
    trainer.record_chat_episode('s','对，就是昆明','我知道。',ctx)
    with db.connect() as con:
        rows=con.execute("SELECT reward,feedback_source FROM mem_recall_episodes WHERE session_id='s' ORDER BY created_at").fetchall()
        assert rows[-1]['reward']==.75
        assert rows[-2]['reward']==.75


def test_training_endpoints_and_settings(isolated,monkeypatch):
    monkeypatch.setattr(evaluator,'evaluate_benchmark',lambda bundle=None:{'total_cases':64,'recall_at_5':1,'mrr':1,'implicit_slot_acc':1,'taboo_safety_rate':1,'composite_score':1,'per_suite':{},'failed_cases':[]})
    monkeypatch.setattr(evaluator,'evaluate_live_self_probes',lambda *a,**k:{'probes':0,'blind_spots':[],'blind_spots_fixed':0,'hard_negative_pairs':[],'blind_spot_rate':0})
    with TestClient(app) as client:
        status=client.get('/api/memory/training/status')
        assert status.status_code==200 and 'active_bundle' in status.json()
        assert client.post('/api/memory/training/run',json={'intensity':'eco','epochs':1}).status_code==200
        assert client.get('/api/memory/diagnostics?limit=10').status_code==200
        episode=trainer.record_chat_episode('api-session','记住这句话','已记录。',{})['episode_id']
        feedback=client.post('/api/memory/feedback',json={'target_type':'episode','target_id':episode,'feedback':'accepted','note':'confirmed'})
        assert feedback.status_code==200
        assert client.post('/api/memory/feedback',json={'target_type':'unknown','target_id':'x','feedback':'accepted'}).status_code==422
        assert client.post('/api/memory/training/rollback',json={'version':1}).status_code==200
        settings=client.patch('/api/settings',json={'memory_auto_train':False,'memory_train_intensity':'balanced','memory_train_interval_min':25,'sfx_enabled':True,'sfx_volume':0.45,'sfx_theme':'crystal_minimal'})
        assert settings.status_code==200
        assert settings.json()['memory_auto_train'] is False
        assert settings.json()['memory_train_interval_min']==25
        assert client.patch('/api/settings',json={'memory_train_interval_min':4}).status_code==422
        assert client.patch('/api/settings',json={'sfx_theme':'loud'}).status_code==422


def test_shadow_gate_rejects_regression_and_safety_loss(isolated,monkeypatch):
    with db.connect() as con:
        version=weights.save_weight_bundle(con,weights.defaults(),notes='starting active version')
        weights.activate_weight_version(con,version)
    live={'probes':0,'blind_spots':[],'blind_spots_fixed':0,'hard_negative_pairs':[],'blind_spot_rate':0}
    monkeypatch.setattr(evaluator,'evaluate_live_self_probes',lambda *a,**k:live)
    values=[{'composite_score':.9,'taboo_safety_rate':1.0},{'composite_score':.8,'taboo_safety_rate':1.0}]
    monkeypatch.setattr(evaluator,'evaluate_benchmark',lambda bundle=None:values.pop(0))
    first=trainer.run_autonomous_training_cycle(intensity='eco',epochs=1)
    assert first['promoted'] is False
    values.extend([{'composite_score':.8,'taboo_safety_rate':1.0},{'composite_score':.9,'taboo_safety_rate':.99}])
    second=trainer.run_autonomous_training_cycle(intensity='eco',epochs=1)
    assert second['promoted'] is False
    assert second['after_metrics']['taboo_safety_rate']==.99


def test_live_blind_spot_repair_closes_issue(isolated,monkeypatch):
    anchor=ne.ingest_fact('我偏爱收藏蓝色陶瓷杯','preference',['蓝色陶瓷杯'],4)
    with db.connect() as con:
        version=weights.save_weight_bundle(con,weights.defaults(),notes='active repair test')
        weights.activate_weight_version(con,version)
    blind={'neuron_id':anchor['id'],'probe':'你记得蓝色陶瓷杯吗','root_cause':'weak_fiber','positive_features':{},'negative_features':{},'intent':'general'}
    probes=[{'probes':1,'blind_spots':[blind],'hard_negative_pairs':[]},{'probes':1,'blind_spots':[],'hard_negative_pairs':[]}]
    monkeypatch.setattr(evaluator,'evaluate_benchmark',lambda bundle=None:{'composite_score':.8,'taboo_safety_rate':1.0})
    def live_probe(_bundle=None,run_id=None,record_issues=False):
        result=probes.pop(0)
        if record_issues:
            with db.connect() as con:
                data_curator.issue(con,run_id,'recall_blind_spot',[anchor['id']],blind['probe'],blind['root_cause'])
        return result
    monkeypatch.setattr(evaluator,'evaluate_live_self_probes',live_probe)
    monkeypatch.setattr(evaluator,'golden_training_pairs',lambda bundle=None:[])
    monkeypatch.setattr(ne,'prime_neuron_locally',lambda neuron_id:'capsule')
    result=trainer.run_autonomous_training_cycle(intensity='eco',epochs=1)
    assert result['blind_spots_fixed']==1
    with db.connect() as con:
        row=con.execute("SELECT status,fix_action FROM mem_diagnostic_issues WHERE run_id=? AND issue_type='recall_blind_spot'",(result['id'],)).fetchone()
    assert row['status']=='resolved'
    assert 're-prime' in row['fix_action']
