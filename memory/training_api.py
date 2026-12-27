"""HTTP surface for opt-in training control and diagnostics."""
from fastapi import APIRouter, HTTPException, Query

from core import db
from memory import trainer

router=APIRouter()

@router.get('/api/memory/training/status')
def status():return trainer.training_status()

@router.post('/api/memory/training/run')
def run(body:dict|None=None):
    body=body or {}
    intensity=body.get('intensity');epochs=body.get('epochs')
    if intensity is not None and intensity not in {'high','balanced','eco'}:raise HTTPException(422,'intensity 无效')
    if epochs is not None and (isinstance(epochs,bool) or not isinstance(epochs,int) or not 1<=epochs<=50):raise HTTPException(422,'epochs 必须在 1..50')
    return trainer.run_autonomous_training_cycle(intensity=intensity,epochs=epochs)

@router.post('/api/memory/training/rollback')
def rollback(body:dict|None=None):
    body=body or {}
    try:return trainer.rollback_weights(body.get('version'),body.get('run_id'))
    except (TypeError,ValueError) as exc:raise HTTPException(422,str(exc)) from exc

@router.get('/api/memory/diagnostics')
def diagnostics(limit:int=Query(30,ge=1,le=100)):
    with db.connect() as con: rows=[dict(r) for r in con.execute('SELECT * FROM mem_diagnostic_issues ORDER BY created_at DESC LIMIT ?',(limit,))]
    return {'issues':rows,'count':len(rows)}
