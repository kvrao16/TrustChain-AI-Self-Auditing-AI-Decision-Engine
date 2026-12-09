"""Dashboard stats, Decision Health metrics, graphs, model/policy info, audit log."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import services
from ..config import APP_VERSION, CORS_ORIGINS, DATABASE_URL, MAX_INPUT_CHARS
from ..database import get_db
from ..engine.policy import DEFAULT_POLICY, POLICY_SCHEMA_DOC
from ..models import AuditEvent, Decision
from ..schemas import PolicyUpdateRequest

router = APIRouter(prefix="/api", tags=["insights"])


@router.get("/stats")
def stats(db: Session = Depends(get_db)):
    return services.dashboard_stats(db)


@router.get("/metrics")
def metrics(db: Session = Depends(get_db)):
    return services.health_metrics(db)


@router.get("/graph/overview")
def graph_overview(limit: int = Query(14, ge=1, le=60), db: Session = Depends(get_db)):
    return services.overview_graph(db, limit)


@router.get("/model")
def model_info(request: Request, db: Session = Depends(get_db)):
    pv = services.active_policy(db)
    return {
        "model": request.app.state.classifier.info(),
        "offline_evaluation": services.offline_metrics(),
        "policy": {"version": pv.version, "config": pv.config, "note": pv.note, "schema": POLICY_SCHEMA_DOC},
        "system": {"app_version": APP_VERSION, "database": DATABASE_URL.split("///")[0] + "///…",
                   "cors_origins": CORS_ORIGINS, "max_input_chars": MAX_INPUT_CHARS,
                   "decisions_stored": db.query(Decision).count()},
        "learned_reliability": services.learned_reliability(db),
    }


@router.put("/policy")
def update_policy(body: PolicyUpdateRequest, db: Session = Depends(get_db)):
    bad = set(body.changes) - set(DEFAULT_POLICY)
    if bad:
        raise HTTPException(status_code=422, detail=f"Unknown policy keys: {sorted(bad)}")
    for k, v in body.changes.items():
        default = DEFAULT_POLICY[k]
        if isinstance(default, float) and (not isinstance(v, (int, float)) or not 0 <= v <= 1):
            raise HTTPException(status_code=422, detail=f"{k} must be a number between 0 and 1")
        if k == "high_risk_action" and v not in ("REJECT", "ESCALATE"):
            raise HTTPException(status_code=422, detail="high_risk_action must be REJECT or ESCALATE")
    pv = services.update_policy(db, body.changes, body.note)
    return {"version": pv.version, "config": pv.config}


@router.get("/audit/events")
def audit_events(limit: int = Query(100, ge=1, le=1000), decision_id: str | None = None, db: Session = Depends(get_db)):
    q = select(AuditEvent).order_by(AuditEvent.id.desc()).limit(limit)
    if decision_id:
        q = q.where(AuditEvent.decision_id == decision_id)
    return [{"id": e.id, "event_type": e.event_type, "decision_id": e.decision_id, "payload": e.payload,
             "created_at": e.created_at.isoformat(), "prev_hash": e.prev_hash, "hash": e.hash} for e in db.scalars(q)]


@router.get("/audit/verify")
def audit_verify(db: Session = Depends(get_db)):
    return services.verify_chain(db)
