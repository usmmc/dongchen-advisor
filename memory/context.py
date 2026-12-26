from memory.history import get_recent_context
from memory.neuro_engine import evaluate_proactive_triggers, recall_guided
from memory.profile import get_profile
from memory.store import list_memories


def build_memory_context(user_message: str, session_id: str) -> dict:
    result=recall_guided(user_message,limit=8)
    recalled=[x for x in result["active_memories"] if x.get("legacy_memory_id") is not None]
    seen={x["legacy_memory_id"] for x in recalled}
    for item in list_memories():
        if item["category"] in {"preference","taboo"} and item["id"] not in seen:
            recalled.append(item); seen.add(item["id"])
    return {"profile":get_profile(),"memories":recalled[:8],"recent_history":get_recent_context(session_id,max_turns=10),
      "dormant_chain":result["dormant_chain"],"primed_hit":result["primed_hit"],"steering_intent":result["intent"],"activated_fibers":result["activated_fibers"],"anticipations":evaluate_proactive_triggers({"recent_message":user_message})}
