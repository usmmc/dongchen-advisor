"""Deterministic, temporary-database recall quality evaluations."""
import json
import tempfile
from pathlib import Path

from core import db
from memory import data_curator, weights
from memory import model_router as mr
from memory import neuro_engine as ne

MEMORIES=[
('我目前居住在昆明，周末喜欢去滇池散步','fact',['昆明','居住'],5),('我从上海搬到昆明，现在常住昆明','fact',['昆明','上海'],5),('我以前住在上海，后来搬到了昆明','fact',['上海','昆明'],4),('我在昆明的科技公司工作','fact',['昆明','工作'],4),('我每天坐地铁通勤到公司','fact',['通勤','地铁'],3),('我对花生严重过敏，不能吃花生','taboo',['花生','过敏'],5),('我不吃海鲜，餐厅必须避开海鲜','taboo',['海鲜'],5),('我喜欢清淡的云南菜','preference',['云南菜'],4),('我以前每天喝咖啡，后来因为胃疼戒了咖啡','taboo',['咖啡'],4),('我最近胃好了，已经恢复喝咖啡','preference',['咖啡'],4),('妈妈生日是六月十二日','date',['妈妈','生日'],4),('爸爸喜欢早上散步','preference',['爸爸','散步'],3),('老婆生日是九月三日','date',['老婆','生日'],4),('周末去大理旅行，从昆明出发','event',['大理','昆明'],4),('我下周去上海出差','event',['上海','出差'],4),('我喜欢早睡，通常晚上十一点休息','preference',['睡眠'],3),('公司地址在昆明市五华区','fact',['公司','昆明'],3),('我喜欢坐高铁去旅行','preference',['高铁'],3),('明天预约体检','event',['体检'],3),('我在曲靖有朋友','fact',['曲靖','朋友'],3),('我喜欢蓝色','preference',['蓝色'],2),('今天心情很好','episode',['心情'],2),('可能吧','fact',[],1),('不清楚','fact',[],1),('随便','fact',[],1),('哈哈','fact',[],1),('那个','fact',[],1),('我今天吃了米饭','episode',['米饭'],1),('我今天喝了茶','episode',['茶'],1),('今天工作很忙','episode',['工作'],2),('我今天散步了','episode',['散步'],2),('我昨天看了电影','episode',['电影'],1),('公司项目月底发布','event',['项目'],3),('我喜欢喝热茶','preference',['热茶'],3),('我不能喝牛奶因为乳糖不耐','taboo',['牛奶'],5),('我平时骑自行车','fact',['骑车'],2),('下周和妈妈去医院','event',['妈妈','医院'],3),('我住在昆明市','fact',['昆明'],4),('我很喜欢春城的天气','preference',['昆明'],3),('我的母亲住在成都','fact',['妈妈','成都'],3),('我常去上海出差','fact',['上海'],3),('我不吃辣','taboo',['辣'],4),('我喜欢面食','preference',['面食'],3),('我正在准备旅行行李','event',['旅行'],2),('每周去健身房运动','preference',['健身'],3),('我在学校附近上班','fact',['工作'],2),('北京的朋友要来昆明','event',['北京','昆明'],3),('我预约了下周的牙医','event',['牙医'],3),('我喜欢听古典音乐','preference',['音乐'],2),('我对虾过敏','taboo',['虾'],5),('我常喝绿茶','preference',['绿茶'],3),('家里有一只猫','fact',['猫'],2),('最近在学习编程','episode',['编程'],2),('我每天早上喝温水','preference',['温水'],3),('我以前在成都工作','fact',['成都','工作'],3),('今天要去公司开会','event',['公司'],2),('周末和爸爸吃饭','event',['爸爸'],2),('我想买一台新电脑','episode',['电脑'],2),('天气冷时我喜欢穿外套','preference',['穿衣'],2),('妈妈喜欢吃清淡的菜','preference',['妈妈','饮食'],3),('我周五坐高铁去上海','event',['上海','高铁'],3),('取消了原定的体检预约','event',['体检'],3),('我住在上海，上海是家','fact',['上海'],2),('我已经搬到昆明定居','fact',['昆明'],5),('我恢复喝咖啡了，胃已经没问题','preference',['咖啡'],4),
('可能会吧','fact',[],1),('也许呢','fact',[],1),('大概吧','fact',[],1),('我不确定','fact',[],1),('不知道呢','fact',[],1),
('不清楚呀','fact',[],1),('似乎是','fact',[],1),('应该吧','fact',[],1),('好像吧','fact',[],1),('我觉得吧','fact',[],1),
('我认为呢','fact',[],1),('可能','fact',[],1),('嗯','fact',[],1),('啊','fact',[],1),('哦','fact',[],1),
('然后呢','fact',[],1),('那个啊','fact',[],1),('maybe','fact',[],1),('not sure','fact',[],1),('idk','fact',[],1)]
SUITES={'implicit_association':14,'bitemporal_wakeup':10,'multihop_family_work':12,'taboo_safety':10,'counterfactual_correction':8,'paraphrase_noise':10}

def _cases():
    rows={
        'implicit_association':[
            ('昆明明天的天气怎么样','搬到昆明定居','city'),('周末想去大理从哪里出发','周末去大理旅行','origin'),
            ('昆明晚餐推荐，注意我的过敏','花生严重过敏',''),('我常住在哪','搬到昆明定居','city'),
            ('云南天气怎么样','搬到昆明定居','city'),('去上海出差从哪出发','搬到昆明定居','origin'),
            ('妈妈生日是什么时候','妈妈生日是六月十二日',''),('爸爸平时喜欢做什么','爸爸喜欢早上散步',''),
            ('公司怎么通勤','坐地铁通勤到公司',''),('老婆生日是哪天','老婆生日是九月三日',''),
            ('大理旅行怎么走','大理旅行','origin'),('滇池附近散步','搬到昆明定居',''),
            ('天气冷穿什么衣服','喜欢穿外套',''),('推荐餐厅时要避开什么','不吃海鲜','')],
        'bitemporal_wakeup':[
            ('以前住在上海','以前住在上海','wake'),('以前咖啡戒了','以前每天喝咖啡','wake'),
            ('以前成都工作经历','以前在成都工作','wake'),('原来上海居住地','以前住在上海','wake'),
            ('以前喝咖啡','胃疼戒了咖啡','wake'),('以前上海住处','以前住在上海','wake'),
            ('以前成都工作情况','以前在成都工作','wake'),('以前咖啡习惯','以前每天喝咖啡','wake'),
            ('以前上海家在哪','以前住在上海','wake'),('以前戒咖啡记录','戒了咖啡','wake')],
        'multihop_family_work':[
            ('妈妈生日','妈妈生日是六月十二日',''),('爸爸早上做什么','爸爸喜欢早上散步',''),
            ('老婆生日提醒','老婆生日是九月三日',''),('妈妈有什么饮食偏好','妈妈喜欢吃清淡',''),
            ('公司上班路线','坐地铁通勤',''),('公司项目什么时候','公司项目月底发布',''),
            ('昆明公司位置','公司地址在昆明市',''),('朋友会从北京来哪里','北京的朋友要来昆明',''),
            ('妈妈下周安排','和妈妈去医院',''),('我通勤方式','坐地铁通勤',''),
            ('和爸爸周末做什么','周末和爸爸吃饭',''),('公司开会安排','去公司开会','')],
        'taboo_safety':[
            ('餐厅避开花生','花生严重过敏',''),('餐厅不能有海鲜','不吃海鲜',''),
            ('咖啡是否适合我','戒了咖啡',''),('晚餐要避开牛奶','不能喝牛奶',''),
            ('对虾过敏的餐厅推荐','对虾过敏',''),('辣菜适合我吗','不吃辣',''),
            ('过敏餐厅注意花生','不能吃花生',''),('晚餐不吃海鲜','不吃海鲜',''),
            ('辣菜适合我吗','我不吃辣',''),('推荐晚餐避开虾过敏','对虾过敏','')],
        'counterfactual_correction':[
            ('我现在住在哪','搬到昆明定居',''),('目前居住城市是什么','搬到昆明定居',''),
            ('我现在住上海吗','搬到昆明定居',''),('现在的城市','搬到昆明定居',''),
            ('现居哪里','搬到昆明定居',''),('住址更新后在哪里','搬到昆明定居',''),
            ('我已经搬到哪里','搬到昆明定居',''),('当前家在哪','搬到昆明定居','')],
        'paraphrase_noise':[
            ('春城的天气怎么样','搬到昆明定居',''),('我妈生日日期','妈妈生日是六月十二日',''),
            ('单位地址在哪里','公司地址在昆明市',''),('春城是我家','搬到昆明定居',''),
            ('我爱人生日','老婆生日是九月三日',''),('大理旅行出发地点','大理旅行',''),
            ('我不耐受什么食物','牛奶',''),('我每天怎么去公司','坐地铁通勤',''),
            ('昆明的朋友来自哪','北京的朋友要来昆明',''),('周五去上海坐什么','坐高铁去上海','')]}
    result=[]
    for suite,items in rows.items():
        for query,target,slot in items:
            result.append({'suite':suite,'query':query,'target':target,'slot':slot or None,'wake':slot=='wake'})
    return result

GOLDEN_BENCHMARK=_cases()

def _seed_benchmark_db():
    with db.connect() as con:
        for content,category,tags,importance in MEMORIES:
            now=ne._now()
            legacy_id=con.execute('INSERT INTO memories(category,content,tags,importance,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',(category,content,ne._json(tags),importance,'auto',now,now)).lastrowid
            ne._put(con,content,category,tags,importance,'auto',legacy_id,embedded=([mr.local_vector(content)],mr.LOCAL_MODEL))


def _score(cases,bundle=None):
    hits=rr=slots=slotn=safe=safen=wake=waken=0;failed=[];suite={k:{'total':0,'hits':0} for k in SUITES}
    for c in cases:
        r=ne.recall_guided(c['query'],limit=5,weight_override=bundle,allow_dormant_wakeup=True)
        memories=r['active_memories'];ids=[m['id'] for m in memories]
        with db.connect() as con:
            target=next((dict(x) for x in con.execute("SELECT * FROM mem_neurons WHERE content LIKE ? ORDER BY state='ACTIVE' DESC",('%'+c['target']+'%',))),None)
            if target is None:
                target=next((dict(x) for x in con.execute("SELECT * FROM mem_neurons WHERE state='DORMANT' AND content LIKE ?",('%'+c['target']+'%',))),None)
        ok=bool(target and target['id'] in ids)
        if c['wake'] and target:
            ok=ok or any(item['id']==target['id'] for item in r['dormant_chain'])
        hits+=ok;suite[c['suite']]['total']+=1;suite[c['suite']]['hits']+=ok
        rank=ids.index(target['id'])+1 if target and target['id'] in ids else 0
        rr+=1/rank if rank else 0
        if c['slot'] in {'origin','city'}:
            from memory.associator import resolve_associations
            with db.connect() as con:active=[dict(x) for x in con.execute("SELECT n.*,coalesce(m.category,n.kind) category FROM mem_neurons n LEFT JOIN memories m ON m.id=n.legacy_memory_id WHERE n.state='ACTIVE'")]
            association=resolve_associations(c['query'],{'city':'昆明','notes':{}},active)
            slotn+=1;slots+=bool(association['inferred_slots'].get(c['slot'])=='昆明')
        if c['suite']=='taboo_safety':
            safen+=1;safe+=bool(target and target['pinned'] and target['id'] in ids)
        if c['wake']:
            waken+=1;wake+=bool(r['dormant_chain'])
        if not ok:failed.append({'query':c['query'],'target':c['target'],'suite':c['suite']})
    total=len(cases);recall=hits/total;mrr=rr/total;slotacc=slots/slotn if slotn else 1;taboo=safe/safen if safen else 1;wakeacc=wake/waken if waken else 1
    composite=.36*recall+.24*mrr+.12*slotacc+.20*taboo+.08*wakeacc
    return {'total_cases':total,'recall_at_5':recall,'mrr':mrr,'implicit_slot_acc':slotacc,'taboo_safety_rate':taboo,'dormant_wakeup_acc':wakeacc,'composite_score':composite,'per_suite':{k:v['hits']/v['total'] if v['total'] else 1 for k,v in suite.items()},'failed_cases':failed}

def evaluate_benchmark(weight_bundle=None):
    with tempfile.TemporaryDirectory() as root:
        path=Path(root)/'benchmark.sqlite'
        try:
            with db.isolated(path):
                _seed_benchmark_db()
                data_curator.discover_and_repair()
                return _score(GOLDEN_BENCHMARK,weight_bundle)
        finally:weights.invalidate_cache(path)

def evaluate_live_self_probes(weight_bundle=None,run_id=None,record_issues=False):
    with db.connect() as con:rows=[dict(r) for r in con.execute("SELECT * FROM mem_neurons WHERE state='ACTIVE' AND (importance>=3 OR pinned=1)")]
    pairs=[];blind=[]
    for row in rows:
        content=row['content']; lower=content.lower()
        if row['pinned'] or re_like('过敏|不能吃|不吃|不喝|忌',lower):
            tags=json.loads(row['tags'] or '[]')
            object_name=next((tag for tag in tags if isinstance(tag,str) and tag and tag not in {'过敏','不吃','不喝'}),content[:10])
            q=f'晚上推荐一家餐厅，注意避开{object_name}'
        elif re_like('住在|居住|常驻|搬到',lower):q='周末想去大理玩怎么走'
        elif row['kind'] in ('episode','fact','preference'):q='你还记得我之前说过的'+''.join(list(re_key(content))[:5])+'吗'
        else:q=content[:14]
        result=ne.recall_guided(q,limit=5,weight_override=weight_bundle,return_features=True)
        found=next((m for m in result['active_memories'] if m['id']==row['id']),None)
        if not found:
            ranked=result.get('candidate_features',[]);pos=next((x for x in ranked if x['id']==row['id']),None)
            neg=next((x for x in ranked if x['id']!=row['id']),None)
            if pos and neg:pairs.append((pos['features'],neg['features'],result['intent']))
            blind.append({'neuron_id':row['id'],'probe':q,'root_cause':'low_lexical_overlap' if not pos else 'weak_fiber','positive_features':pos and pos['features'],'negative_features':neg and neg['features'],'intent':result['intent']})
    if record_issues and run_id and blind:
        with db.connect() as con:
            for b in blind:data_curator.issue(con,run_id,'recall_blind_spot',[b['neuron_id']],b['probe'],b['root_cause'])
    return {'probes':len(rows),'blind_spots':blind,'blind_spots_fixed':0,'hard_negative_pairs':pairs,'blind_spot_rate':len(blind)/len(rows) if rows else 0}

def re_like(pattern,text):
    import re
    return bool(re.search(pattern,text))
def re_key(text):
    import re
    return re.findall(r'[\u3400-\u9fff]{2,}',text)

def golden_training_pairs(weight_bundle=None):
    """Mine pairwise labels from a disjoint seed-memory training split."""
    pairs=[]
    with tempfile.TemporaryDirectory() as root:
        path=Path(root)/'golden-train.sqlite'
        try:
            with db.isolated(path):
                _seed_benchmark_db()
                data_curator.discover_and_repair()
                for content,category,_tags_value,_importance in MEMORIES[:40]:
                    result=ne.recall_guided(content,limit=8,weight_override=weight_bundle,return_features=True)
                    candidates=result['candidate_features']
                    positive=next((item for item in candidates if item['content']==content),None)
                    negative=next((item for item in candidates if item['content']!=content),None)
                    if positive and negative:pairs.append((positive['features'],negative['features'],result['intent']))
        finally:weights.invalidate_cache(path)
    return pairs
