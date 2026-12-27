import re

from core import db
from memory.associator import resolve_associations
from memory.history import get_recent_context
from memory.neuro_engine import (
    evaluate_proactive_triggers,
    recall_by_entities,
    recall_guided,
)
from memory.profile import get_profile
from memory.schedule_hub import get_unified_schedule
from memory.temporal_parser import is_query_or_question, resolve_target_dates


def build_memory_context(user_message: str, session_id: str) -> dict:
    result = recall_guided(user_message, limit=8, return_features=True)
    with db.connect() as con:
        active = [dict(r) for r in con.execute(
            "SELECT n.id,n.legacy_memory_id,n.tree_id,n.kind,n.content,n.summary,n.tags,n.importance,"
            "n.state,n.valid_from,n.valid_until,n.recorded_at,n.pinned,n.recall_count,n.activation,"
            "n.confidence,m.category FROM mem_neurons n LEFT JOIN memories m ON m.id=n.legacy_memory_id "
            "WHERE n.state='ACTIVE' ORDER BY n.recorded_at DESC"
        )]
    recalled = list(result['active_memories'])
    recalled.extend(m for m in active if m.get('category') in {'preference', 'taboo', 'date', 'event'} or re.search('我叫|姓名|身份|居住|住在|定居|常住|常驻|现居|生活在|家在|工作|上班|公司位于', m['content']))
    profile = get_profile()
    history = get_recent_context(session_id, max_turns=10)
    associations = resolve_associations(user_message, profile, active, history)
    recalled.extend(recall_by_entities([associations['rewritten_query']]))
    unique = {str(m.get('legacy_memory_id') or m['id']): m for m in recalled}
    dates = resolve_target_dates(user_message)
    overview = get_unified_schedule()
    requested_schedule = get_unified_schedule(target_date=dates[0]['date']) if dates else {}
    schedule_query = is_query_or_question(user_message) and bool(
        re.search('日程|安排|待办|干啥|干嘛|有什么事|有啥事', user_message)
    )
    schedule = requested_schedule or (overview if schedule_query else {})
    return dict(profile=profile, memories=list(unique.values()), recent_history=history, unified_schedule=schedule,
                requested_schedule=requested_schedule, schedule_overview=overview,
                recall_episode_meta={'query':user_message,'intent':result['intent'],'rewritten_query':associations['rewritten_query'],'candidate_features':result.get('candidate_features',[]),'selected_ids':[m['id'] for m in result['active_memories']],'inferred_slots':associations['inferred_slots']}, dormant_chain=result['dormant_chain'], primed_hit=result['primed_hit'], steering_intent=result['intent'], activated_fibers=result['activated_fibers'], anticipations=evaluate_proactive_triggers({'recent_message': user_message}), **associations)
