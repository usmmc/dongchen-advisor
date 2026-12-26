from __future__ import annotations

from fastapi import APIRouter, HTTPException, Response

from memory import profile, store

router = APIRouter()


@router.get("/api/profile")
def get_profile():
    return profile.get_profile()


@router.patch("/api/profile")
def patch_profile(changes: dict):
    return profile.update_profile(changes)


@router.get("/api/memories")
def get_memories(
    category: str | None = None,
    q: str | None = None,
    query: str | None = None,
):
    return store.list_memories(category=category, query=q or query)


@router.post("/api/memories", status_code=201)
def post_memory(body: dict):
    try:
        return store.create_memory(body)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.patch("/api/memories/{memory_id}")
def patch_memory(memory_id: int, body: dict):
    try:
        item = store.update_memory(memory_id, body)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if item is None:
        raise HTTPException(status_code=404, detail="memory not found")
    return item


@router.delete("/api/memories/{memory_id}", status_code=204)
def delete_memory(memory_id: int):
    if not store.delete_memory(memory_id):
        raise HTTPException(status_code=404, detail="memory not found")
    return Response(status_code=204)


@router.delete("/api/memories", status_code=204)
def clear_memories(confirm: bool = False):
    if not confirm:
        raise HTTPException(status_code=400, detail="confirm=true is required")
    store.clear_memories()
    return Response(status_code=204)


@router.get("/api/memories/export")
def export_memories():
    return store.export_memories()

from memory import neuro_engine


@router.get('/api/memory/forest')
def memory_forest(): return neuro_engine.forest_snapshot()

@router.post('/api/memory/recall')
def memory_recall(body: dict): return neuro_engine.recall_guided(body.get('query',''),body.get('intent'),body.get('limit',8))

@router.get('/api/memory/anticipations')
def anticipations(): return neuro_engine.evaluate_proactive_triggers()

@router.post('/api/memory/anticipations/{trigger_id}/feedback')
def anticipation_feedback(trigger_id: str, body: dict): return neuro_engine.record_feedback('trigger',trigger_id,body.get('feedback','dismissed'),body.get('note',''))

@router.post('/api/memory/feedback')
def memory_feedback(body: dict): return neuro_engine.record_feedback(body.get('target_type','fiber'),body.get('target_id',''),body.get('feedback','irrelevant'),body.get('note',''))

@router.post('/api/memory/sleep-consolidate')
def sleep_consolidate(): return neuro_engine.run_sleep_consolidation()

@router.delete('/api/memory/neurons/{neuron_id}',status_code=204)
def delete_neuron(neuron_id: str):
    if not neuro_engine.wipe_neuron(neuron_id): raise HTTPException(404,'neuron not found')
    return Response(status_code=204)
