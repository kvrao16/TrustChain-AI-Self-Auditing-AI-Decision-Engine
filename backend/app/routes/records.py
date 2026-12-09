"""Decisions, Evidence DNA, conflicts, human review, outcome feedback, trust boundary."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .. import services
from ..database import get_db
from ..models import Conflict, Decision, Evidence
from ..schemas import OutcomeRequest, ResolveConflictRequest, ReviewRequest, VerifyEvidenceRequest
from .analysis import get_decision

router = APIRouter(prefix="/api", tags=["records"])


@router.get("/decisions")
def list_decisions(limit: int = Query(50, ge=1, le=500), decision: str | None = None,
                   boundary: str | None = None, db: Session = Depends(get_db)):
    q = select(Decision).order_by(Decision.created_at.desc()).limit(limit)
    if decision:
        q = q.where(Decision.decision == decision.upper())
    if boundary:
        q = q.where(Decision.trust_boundary == boundary.upper())
    return [services.decision_summary(d) for d in db.scalars(q)]


@router.get("/decisions/{decision_id}")
def decision_detail(decision_id: str, db: Session = Depends(get_db)):
    return services.decision_detail(get_decision(db, decision_id))


@router.get("/decisions/{decision_id}/graph")
def decision_graph(decision_id: str, db: Session = Depends(get_db)):
    return services.decision_graph(get_decision(db, decision_id))


@router.post("/decisions/{decision_id}/review")
def review(decision_id: str, body: ReviewRequest, db: Session = Depends(get_db)):
    d = get_decision(db, decision_id)
    d.review_status = "reviewed"
    d.human_decision = body.final_decision
    d.human_notes = body.notes
    d.reviewed_at = datetime.now(timezone.utc)
    services.append_audit(db, "human_review", d.id, {"final_decision": body.final_decision, "notes": body.notes,
                                                     "reviewer": body.reviewer, "system_decision": d.decision})
    db.commit()
    return services.decision_detail(d)


@router.post("/decisions/{decision_id}/outcome")
def outcome(decision_id: str, body: OutcomeRequest, db: Session = Depends(get_db)):
    d = get_decision(db, decision_id)
    services.record_outcome(db, d, body.actual_label, body.notes, body.reviewer)
    db.refresh(d)
    return services.decision_detail(d)


@router.get("/evidence")
def list_evidence(category: str | None = None, polarity: str | None = None, status: str | None = None,
                  source: str | None = None, q: str | None = Query(None, max_length=200),
                  limit: int = Query(200, ge=1, le=1000), db: Session = Depends(get_db)):
    query = select(Evidence).order_by(Evidence.created_at.desc()).limit(limit)
    if category:
        query = query.where(Evidence.category == category)
    if polarity:
        query = query.where(Evidence.polarity == polarity)
    if status:
        query = query.where(Evidence.verification_status == status)
    if source:
        query = query.where(Evidence.source == source)
    if q:
        like = f"%{q}%"
        query = query.where(or_(Evidence.text_span.ilike(like), Evidence.label.ilike(like), Evidence.id.ilike(like)))
    return [services.evidence_dict(e) for e in db.scalars(query)]


@router.get("/evidence/{evidence_id}")
def evidence_dna(evidence_id: str, db: Session = Depends(get_db)):
    e = db.get(Evidence, evidence_id)
    if not e:
        raise HTTPException(status_code=404, detail=f"Evidence {evidence_id} not found")
    d = e.decision
    related = db.scalars(select(Evidence).where(Evidence.fingerprint == e.fingerprint, Evidence.id != e.id)).all()
    conflicts = [services.conflict_dict(c) for c in d.conflicts if e.id in c.evidence_ids]
    trace_item = next((x for x in d.trace["evidence"] if x["id"] == e.id), {})
    return {
        "evidence": services.evidence_dict(e),
        "trace_record": trace_item,
        "original_input": {"text": d.input_text, "metadata": d.input_metadata},
        "decision": services.decision_summary(d),
        "conflicts": conflicts,
        "same_fingerprint_elsewhere": [{"evidence_id": r.id, "decision_id": r.decision_id,
                                        "created_at": r.created_at.isoformat(),
                                        "decision": r.decision.decision} for r in related],
    }


@router.post("/evidence/{evidence_id}/verify")
def verify_evidence(evidence_id: str, body: VerifyEvidenceRequest, db: Session = Depends(get_db)):
    e = db.get(Evidence, evidence_id)
    if not e:
        raise HTTPException(status_code=404, detail=f"Evidence {evidence_id} not found")
    if e.source == "model":
        raise HTTPException(status_code=422, detail="Model outputs are verified through outcome feedback, not here.")
    previous = e.verification_status
    e.verification_status = body.status
    e.verification_notes = body.notes
    services.append_audit(db, "evidence_verified", e.decision_id, {"evidence_id": e.id, "from": previous,
                                                                   "to": body.status, "notes": body.notes})
    db.commit()
    return services.evidence_dict(e)


@router.get("/conflicts")
def list_conflicts(status: str | None = None, db: Session = Depends(get_db)):
    q = select(Conflict).order_by(Conflict.id)
    if status:
        q = q.where(Conflict.status == status)
    out = []
    for c in db.scalars(q):
        item = services.conflict_dict(c)
        ev = {e.id: e for e in c.decision.evidence}
        item["evidence"] = [services.evidence_dict(ev[i]) for i in c.evidence_ids if i in ev]
        item["decision"] = services.decision_summary(c.decision)
        out.append(item)
    out.sort(key=lambda x: x["decision"]["created_at"], reverse=True)
    return out


@router.post("/conflicts/{conflict_id}/resolve")
def resolve_conflict(conflict_id: str, body: ResolveConflictRequest, db: Session = Depends(get_db)):
    c = db.get(Conflict, conflict_id)
    if not c:
        raise HTTPException(status_code=404, detail=f"Conflict {conflict_id} not found")
    c.status = "resolved"
    c.resolution = body.resolution
    c.resolution_notes = body.notes
    c.resolved_by = body.resolved_by
    c.resolved_at = datetime.now(timezone.utc)
    services.append_audit(db, "conflict_resolved", c.decision_id, {"conflict_id": c.id, "resolution": body.resolution,
                                                                   "notes": body.notes, "by": body.resolved_by})
    db.commit()
    return services.conflict_dict(c)


@router.get("/trust-boundary")
def trust_boundary(db: Session = Depends(get_db)):
    rows = db.scalars(select(Decision).where(Decision.trust_boundary != "DECISION_AVAILABLE")
                      .order_by(Decision.created_at.desc())).all()
    out = []
    for d in rows:
        res = d.trace["policy"]["result"]
        reasons = [c for c in res["checks"] if c["triggered"] and c["decision"] == "ESCALATE"]
        out.append({**services.decision_summary(d), "explanation": d.explanation,
                    "reasons": reasons, "missing": [c for c in d.trace["information_checks"] if not c["present"]],
                    "open_conflicts": sum(1 for c in d.conflicts if c.status == "open"),
                    "completeness": d.completeness, "human_notes": d.human_notes})
    return out
