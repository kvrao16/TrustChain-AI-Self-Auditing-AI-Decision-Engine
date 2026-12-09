"""Analysis, simulation (Sensitivity Lab), replay and audit export."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from .. import services
from ..database import get_db
from ..engine import pipeline
from ..engine.evidence import CATALOG
from ..engine.policy import DEFAULT_POLICY
from ..models import Decision
from ..scenarios import SCENARIOS
from ..schemas import AnalyzeRequest, SimulateRequest

router = APIRouter(prefix="/api", tags=["analysis"])


def get_decision(db: Session, decision_id: str) -> Decision:
    d = db.get(Decision, decision_id)
    if not d:
        raise HTTPException(status_code=404, detail=f"Decision {decision_id} not found")
    return d


@router.get("/scenarios")
def scenarios():
    return SCENARIOS


@router.post("/demo/load")
def load_demo(request: Request, db: Session = Depends(get_db)):
    """Run every demonstration scenario through the real engine (one click demo setup)."""
    clf = request.app.state.classifier
    pv = services.active_policy(db)
    created = []
    for s in SCENARIOS:
        trace = pipeline.run(s["text"], s["metadata"], pv.config, services.learned_reliability(db), clf)
        d = services.save_decision(db, trace, s["title"], pv.version)
        created.append({"id": d.id, "scenario": s["key"], "decision": d.decision, "trust_boundary": d.trust_boundary})
    return {"created": created}


@router.get("/evidence-catalog")
def evidence_catalog():
    return [{"category": k, "label": v[0], "polarity": v[1], "topic": v[2], "weight": v[3], "explanation": v[4]}
            for k, v in CATALOG.items()]


@router.post("/analyze")
def analyze(body: AnalyzeRequest, request: Request, db: Session = Depends(get_db)):
    clf = request.app.state.classifier
    pv = services.active_policy(db)
    learned = services.learned_reliability(db)
    trace = pipeline.run(body.text, body.metadata(), pv.config, learned, clf)
    d = services.save_decision(db, trace, body.scenario, pv.version)
    return services.decision_detail(d)


@router.post("/decisions/{decision_id}/simulate")
def simulate(decision_id: str, body: SimulateRequest, request: Request, db: Session = Depends(get_db)):
    d = get_decision(db, decision_id)
    allowed = set(DEFAULT_POLICY) - {"trusted_domains"}
    bad = set(body.policy_overrides) - allowed
    if bad:
        raise HTTPException(status_code=422, detail=f"Unknown or non-overridable policy keys: {sorted(bad)}")
    known = {e["id"] for e in d.trace["evidence"]}
    unknown = [i for i in body.exclude_evidence_ids if i not in known]
    if unknown:
        raise HTTPException(status_code=422, detail=f"Evidence not part of this decision: {unknown}")
    overrides = {"sender_verified": body.sender_verified} if body.sender_verified else {}
    if body.sender_verified == "unknown":
        overrides = {"sender_verified": "unknown"}
    result = pipeline.simulate(d.trace, body.exclude_evidence_ids, body.add_evidence_categories, overrides,
                               body.policy_overrides, request.app.state.classifier, body.rescore_model)
    if body.save:
        result["simulation_id"] = services.save_simulation(db, d, result)
    return result


@router.get("/decisions/{decision_id}/replay")
def replay(decision_id: str, request: Request, db: Session = Depends(get_db)):
    """Return the stored trace and re-execute the same inputs with the stored policy
    and stored learned-reliability snapshot to check reproducibility."""
    d = get_decision(db, decision_id)
    clf = request.app.state.classifier
    stored = d.trace
    same_model = stored["model"]["sha256"] == clf.sha256
    rerun = pipeline.run(stored["input"]["text"], stored["input"]["metadata"], stored["policy"]["config"],
                         stored["learned_reliability_snapshot"], clf)
    check = pipeline.compare_for_replay(stored, rerun)
    check["model_artifact_match"] = same_model
    if not same_model:
        check["note"] = "The current model artifact differs from the one recorded; differences may come from the model change."
    services.append_audit(db, "decision_replayed", d.id, {"reproduced": check["reproduced"], "model_match": same_model})
    db.commit()
    return {"decision": services.decision_detail(d), "reproduction": check}


@router.get("/decisions/{decision_id}/trace")
def export_trace(decision_id: str, db: Session = Depends(get_db)):
    d = get_decision(db, decision_id)
    payload = {"decision_id": d.id, "created_at": d.created_at.isoformat(), "trace": d.trace,
               "review": {"status": d.review_status, "human_decision": d.human_decision, "notes": d.human_notes},
               "outcome": services.outcome_dict(d.outcome),
               "conflict_resolutions": [services.conflict_dict(c) for c in d.conflicts],
               "evidence_verification": [{"id": e.id, "status": e.verification_status, "notes": e.verification_notes}
                                         for e in d.evidence]}
    return JSONResponse(payload, headers={"Content-Disposition": f'attachment; filename="{d.id}-trace.json"'})
