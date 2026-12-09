"""Database-backed services: persistence, audit chain, outcome learning, metrics, graphs."""
from __future__ import annotations

import hashlib
import json
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import METRICS_PATH, PIPELINE_METRICS_PATH
from .engine.policy import DEFAULT_POLICY
from .models import AuditEvent, Conflict, Decision, Evidence, Outcome, PolicyVersion, Simulation

GENESIS = "0" * 64
MODEL_PRIOR = (8.0, 2.0)      # Beta prior: mean 0.8, strength 10 pseudo-observations
CATEGORY_PRIOR = (4.0, 1.0)   # Beta prior: mean 0.8, strength 5


# ----------------------------------------------------------------------------- policy
def ensure_default_policy(db: Session) -> None:
    if not db.scalar(select(PolicyVersion).limit(1)):
        db.add(PolicyVersion(version="policy-v1", config=DEFAULT_POLICY, note="Default policy", is_active=True))
        db.commit()


def active_policy(db: Session) -> PolicyVersion:
    return db.scalar(select(PolicyVersion).where(PolicyVersion.is_active.is_(True)).order_by(PolicyVersion.id.desc()))


def update_policy(db: Session, changes: dict, note: str) -> PolicyVersion:
    current = active_policy(db)
    config = {**current.config, **changes}
    n = db.query(PolicyVersion).count() + 1
    for p in db.scalars(select(PolicyVersion)):
        p.is_active = False
    pv = PolicyVersion(version=f"policy-v{n}", config=config, note=note or "Updated via API", is_active=True)
    db.add(pv)
    db.flush()
    append_audit(db, "policy_updated", None, {"version": pv.version, "changes": changes, "note": note})
    db.commit()
    return pv


# ----------------------------------------------------------------------------- audit chain
def _hash(prev: str, event_type: str, decision_id: str | None, payload: dict, ts: str) -> str:
    body = json.dumps({"prev": prev, "type": event_type, "decision": decision_id, "payload": payload, "ts": ts},
                      sort_keys=True, default=str)
    return hashlib.sha256(body.encode()).hexdigest()


def append_audit(db: Session, event_type: str, decision_id: str | None, payload: dict) -> AuditEvent:
    last = db.scalar(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(1))
    prev = last.hash if last else GENESIS
    now = datetime.now(timezone.utc).replace(microsecond=0)
    ev = AuditEvent(event_type=event_type, decision_id=decision_id, payload=payload, created_at=now,
                    prev_hash=prev, hash=_hash(prev, event_type, decision_id, payload, now.isoformat()))
    db.add(ev)
    db.flush()
    return ev


def verify_chain(db: Session) -> dict:
    prev = GENESIS
    events = list(db.scalars(select(AuditEvent).order_by(AuditEvent.id)))
    for ev in events:
        ts = ev.created_at.replace(tzinfo=timezone.utc) if ev.created_at.tzinfo is None else ev.created_at
        expected = _hash(prev, ev.event_type, ev.decision_id, ev.payload, ts.isoformat())
        if ev.prev_hash != prev or ev.hash != expected:
            return {"valid": False, "events_checked": len(events), "broken_at_event": ev.id,
                    "note": "Hash mismatch: this event or an earlier one was modified outside the application."}
        prev = ev.hash
    return {"valid": True, "events_checked": len(events), "head_hash": prev,
            "note": "Tamper-EVIDENT SHA-256 hash chain. It detects edits to individual events; it is not "
                    "cryptographic immutability (someone with database access could rewrite the whole chain)."}


# ----------------------------------------------------------------------------- learning
def learned_reliability(db: Session) -> dict:
    """Beta-posterior reliability learned from VERIFIED outcomes only.
    model:      alpha += 1 when the model's direction matched the verified label, beta += 1 otherwise.
    categories: each counted evidence item that pointed toward the verified label is a success.
    These numbers adjust future confidence weighting; model weights are never retrained here."""
    a, b = MODEL_PRIOR
    cats: dict[str, list[float]] = defaultdict(lambda: list(CATEGORY_PRIOR))
    n_out = 0
    for out in db.scalars(select(Outcome)):
        n_out += 1
        a, b = (a + 1, b) if out.model_correct else (a, b + 1)
        actual_risk = out.actual_label == "suspicious"
        for e in out.decision.trace["evidence"]:
            if e["source"] in ("model", "hypothetical") or e.get("effective_weight", 0) == 0:
                continue
            ok = (e["polarity"] == "risk") == actual_risk
            cats[e["category"]][0 if ok else 1] += 1
    return {
        "outcomes_used": n_out,
        "model": {"alpha": a, "beta": b, "reliability": round(a / (a + b), 4),
                  "observations": n_out, "prior_mean": MODEL_PRIOR[0] / sum(MODEL_PRIOR)},
        "categories": {c: {"alpha": v[0], "beta": v[1], "reliability": round(v[0] / (v[0] + v[1]), 4),
                           "observations": int(v[0] + v[1] - sum(CATEGORY_PRIOR))} for c, v in cats.items()},
        "method": "Beta-Bernoulli posterior mean; priors model Beta(8,2), evidence category Beta(4,1).",
    }


# ----------------------------------------------------------------------------- decisions
def new_decision_id() -> str:
    return f"DEC-{datetime.now(timezone.utc):%y%m%d}-{uuid.uuid4().hex[:6].upper()}"


def save_decision(db: Session, trace: dict, scenario: str | None, policy_version: str) -> Decision:
    c = trace["confidence"]
    did = new_decision_id()
    trace["decision_id"] = did
    trace["policy"]["version"] = policy_version
    d = Decision(
        id=did, input_text=trace["input"]["text"], input_metadata=trace["input"]["metadata"], scenario=scenario,
        model_name=trace["model"]["name"], model_version=trace["model"]["version"], model_sha=trace["model"]["sha256"],
        model_probability=c["model_probability"], rule_score=c["rule_score"], combined_risk=c["combined_risk"],
        decision_confidence=c["decision_confidence"], evidence_quality=c["evidence_quality"],
        completeness=c["completeness"], uncertainty=c["uncertainty"], risk_level=trace["risk_level"],
        decision=trace["decision"], trust_boundary=trace["trust_boundary"], explanation=trace["explanation"],
        policy_version=policy_version, trace=trace,
        review_status="not_required" if trace["trust_boundary"] == "DECISION_AVAILABLE" else "pending",
    )
    db.add(d)
    for e in trace["evidence"]:
        db.add(Evidence(
            id=e["id"], decision_id=did, category=e["category"], label=e["label"], polarity=e["polarity"],
            topic=e["topic"], weight=e["weight"], effective_weight=e["effective_weight"], reliability=e["reliability"],
            text_span=e["text_span"], span_start=e.get("span_start"), span_end=e.get("span_end"), source=e["source"],
            source_detail=e["source_detail"], extraction_method=e["extraction_method"], explanation=e["explanation"],
            verification_status=e["verification_status"], fingerprint=e["fingerprint"], duplicate_of=e.get("duplicate_of")))
    for cf in trace["conflicts"]:
        db.add(Conflict(id=cf["id"], decision_id=did, type=cf["type"], severity=cf["severity"], rule=cf["rule"],
                        evidence_ids=cf["evidence_ids"], explanation=cf["explanation"], status="open"))
    db.flush()
    append_audit(db, "decision_created", did, {
        "decision": d.decision, "trust_boundary": d.trust_boundary, "model_version": d.model_version,
        "model_sha256": d.model_sha, "policy_version": policy_version,
        "trace_sha256": hashlib.sha256(json.dumps(trace, sort_keys=True, default=str).encode()).hexdigest()})
    db.commit()
    return d


def decision_summary(d: Decision) -> dict:
    return {"id": d.id, "created_at": d.created_at.isoformat(), "input_preview": d.input_text[:140],
            "scenario": d.scenario, "decision": d.decision, "trust_boundary": d.trust_boundary,
            "risk_level": d.risk_level, "model_probability": d.model_probability, "combined_risk": d.combined_risk,
            "decision_confidence": d.decision_confidence, "review_status": d.review_status,
            "human_decision": d.human_decision, "conflict_count": len(d.conflicts),
            "evidence_count": len([e for e in d.evidence if e.source != "model"]),
            "has_outcome": d.outcome is not None,
            "outcome": d.outcome.actual_label if d.outcome else None}


def evidence_dict(e: Evidence) -> dict:
    return {c.name: getattr(e, c.name) for c in e.__table__.columns} | {"created_at": e.created_at.isoformat()}


def conflict_dict(c: Conflict) -> dict:
    out = {col.name: getattr(c, col.name) for col in c.__table__.columns}
    out["resolved_at"] = c.resolved_at.isoformat() if c.resolved_at else None
    return out


def outcome_dict(o: Outcome | None) -> dict | None:
    if not o:
        return None
    return {"actual_label": o.actual_label, "model_correct": o.model_correct, "decision_correct": o.decision_correct,
            "error_attribution": o.error_attribution, "notes": o.notes, "reviewer": o.reviewer,
            "created_at": o.created_at.isoformat()}


def decision_detail(d: Decision) -> dict:
    return {
        **decision_summary(d),
        "input_text": d.input_text, "input_metadata": d.input_metadata, "model_name": d.model_name,
        "model_version": d.model_version, "model_sha": d.model_sha, "rule_score": d.rule_score,
        "evidence_quality": d.evidence_quality, "completeness": d.completeness, "uncertainty": d.uncertainty,
        "explanation": d.explanation, "plain_summary": d.trace.get("plain_summary", ""),
        "latency_ms": d.trace.get("latency_ms"), "policy_version": d.policy_version, "human_notes": d.human_notes,
        "reviewed_at": d.reviewed_at.isoformat() if d.reviewed_at else None,
        "trace": d.trace,
        "evidence": [evidence_dict(e) for e in sorted(d.evidence, key=lambda e: -abs(e.effective_weight))],
        "conflicts": [conflict_dict(c) for c in d.conflicts],
        "outcome": outcome_dict(d.outcome),
        "simulations": [{"id": s.id, "created_at": s.created_at.isoformat(), "modifications": s.modifications,
                         "decision_changed": s.result.get("decision_changed"),
                         "simulated_decision": s.result["simulated"]["decision"]} for s in d.simulations],
    }


def save_simulation(db: Session, decision: Decision, result: dict) -> str:
    sid = f"SIM-{uuid.uuid4().hex[:8].upper()}"
    db.add(Simulation(id=sid, decision_id=decision.id, modifications=result["modifications"], result=result))
    append_audit(db, "simulation_run", decision.id, {"simulation_id": sid, "hypothetical": True,
                                                    "simulated_decision": result["simulated"]["decision"]})
    db.commit()
    return sid


# ----------------------------------------------------------------------------- outcomes
def attribute_error(d: Decision, actual_label: str) -> dict:
    """Which component of the pipeline pointed the wrong way?"""
    actual_risk = actual_label == "suspicious"
    t = d.trace
    p, rs = t["confidence"]["model_probability"], t["confidence"]["rule_score"]
    counted = [e for e in t["evidence"] if e["source"] != "model" and e.get("effective_weight", 0) != 0]
    has_rules = bool(counted)
    model_ok = (p >= 0.5) == actual_risk
    rules_ok = ((rs >= 0.5) == actual_risk) if has_rules else None
    if d.decision == "ESCALATE":
        decision_ok = None
    else:
        decision_ok = (d.decision == "REJECT") == actual_risk
    misleading = sorted([e for e in counted if (e["polarity"] == "risk") != actual_risk],
                        key=lambda e: -abs(e["effective_weight"]))
    helpful = [e for e in counted if (e["polarity"] == "risk") == actual_risk]
    combo = t["confidence"]["combination"]
    target = 1.0 if actual_risk else 0.0
    blame = {"model": combo["model_weight_effective"] * abs(p - target),
             "rule_evidence": combo["rule_weight_effective"] * abs(rs - target) if has_rules else 0.0}
    total = sum(blame.values()) or 1.0
    if decision_ok is None:
        verdict = "abstained"
        primary = "none - the system escalated to a human instead of deciding"
    elif decision_ok:
        verdict = "correct"
        primary = "none"
    else:
        verdict = "incorrect"
        primary = max(blame, key=blame.get)
    return {
        "verdict": verdict,
        "model_correct": model_ok,
        "rule_evidence_correct": rules_ok,
        "decision_correct": decision_ok,
        "primary_cause": primary,
        "error_share": {k: round(v / total, 3) for k, v in blame.items()},
        "misleading_evidence": [{"id": e["id"], "label": e["label"], "category": e["category"],
                                 "effective_weight": e["effective_weight"], "span": e["text_span"][:120]} for e in misleading],
        "helpful_evidence": [{"id": e["id"], "label": e["label"], "category": e["category"]} for e in helpful],
        "policy_note": (f"Automatic {d.decision} was permitted at confidence {d.decision_confidence:.2f} by check "
                        f"{t['policy']['result']['decisive_check']}." if d.decision != "ESCALATE"
                        else f"Escalated by check {t['policy']['result']['decisive_check']}."),
        "effect_on_future": "Verified outcome updates the Beta reliability of the model and of each evidence category "
                            "used here; future confidence weighting uses the new values. Model weights are not retrained.",
    }


def record_outcome(db: Session, d: Decision, actual_label: str, notes: str, reviewer: str) -> Outcome:
    attribution = attribute_error(d, actual_label)
    before = learned_reliability(db)
    if d.outcome:
        db.delete(d.outcome)
        db.flush()
    o = Outcome(decision_id=d.id, actual_label=actual_label, model_correct=attribution["model_correct"],
                decision_correct=attribution["decision_correct"], error_attribution=attribution, notes=notes,
                reviewer=reviewer)
    db.add(o)
    db.flush()
    db.refresh(d)
    after = learned_reliability(db)
    attribution["reliability_change"] = {
        "model": {"before": before["model"]["reliability"], "after": after["model"]["reliability"]},
        "categories": {c: {"before": before["categories"].get(c, {}).get("reliability", 0.8), "after": v["reliability"]}
                       for c, v in after["categories"].items()
                       if v["reliability"] != before["categories"].get(c, {}).get("reliability", 0.8)},
    }
    o.error_attribution = attribution
    append_audit(db, "outcome_recorded", d.id, {"actual_label": actual_label, "verdict": attribution["verdict"],
                                                "model_correct": attribution["model_correct"], "reviewer": reviewer})
    db.commit()
    return o


# ----------------------------------------------------------------------------- metrics
def _binary(pairs: list[tuple[bool, bool]]) -> dict:
    tp = sum(1 for p, a in pairs if p and a)
    fp = sum(1 for p, a in pairs if p and not a)
    fn = sum(1 for p, a in pairs if not p and a)
    tn = sum(1 for p, a in pairs if not p and not a)
    prec = tp / (tp + fp) if tp + fp else None
    rec = tp / (tp + fn) if tp + fn else None
    f1 = 2 * prec * rec / (prec + rec) if prec and rec else (0.0 if prec is not None and rec is not None else None)
    r = lambda x: round(x, 4) if x is not None else None  # noqa: E731
    return {"n": len(pairs), "confusion_matrix": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
            "accuracy": r((tp + tn) / len(pairs)) if pairs else None, "precision": r(prec), "recall": r(rec), "f1": r(f1),
            "false_positive_rate": r(fp / (fp + tn)) if fp + tn else None,
            "false_negative_rate": r(fn / (fn + tp)) if fn + tp else None}


def pipeline_metrics() -> dict | None:
    return json.loads(PIPELINE_METRICS_PATH.read_text(encoding="utf-8")) if PIPELINE_METRICS_PATH.exists() else None


def offline_metrics() -> dict | None:
    return json.loads(METRICS_PATH.read_text(encoding="utf-8")) if METRICS_PATH.exists() else None


def health_metrics(db: Session) -> dict:
    outcomes = list(db.scalars(select(Outcome).order_by(Outcome.created_at)))
    model_pairs, auto_pairs, calib, conf_ok, conf_bad, history = [], [], [], [], [], []
    abstained = 0
    for i, o in enumerate(outcomes, 1):
        d = o.decision
        actual = o.actual_label == "suspicious"
        model_pairs.append((d.model_probability >= 0.5, actual))
        calib.append((d.model_probability, actual))
        if d.decision == "ESCALATE":
            abstained += 1
        else:
            auto_pairs.append((d.decision == "REJECT", actual))
            (conf_ok if o.decision_correct else conf_bad).append(d.decision_confidence)
        m_acc = sum(1 for p, a in model_pairs if p == a) / len(model_pairs)
        a_acc = (sum(1 for p, a in auto_pairs if p == a) / len(auto_pairs)) if auto_pairs else None
        history.append({"index": i, "decision_id": d.id, "at": o.created_at.isoformat(),
                        "model_accuracy": round(m_acc, 4), "automated_accuracy": round(a_acc, 4) if a_acc is not None else None,
                        "coverage": round(len(auto_pairs) / i, 4)})
    bins = []
    for lo in (0.0, 0.2, 0.4, 0.6, 0.8):
        sel = [a for p, a in calib if lo <= p < lo + 0.2 or (lo == 0.8 and p == 1.0)]
        if sel:
            ps = [p for p, _ in calib if lo <= p < lo + 0.2 or (lo == 0.8 and p == 1.0)]
            bins.append({"bin": f"{lo:.1f}-{lo + 0.2:.1f}", "n": len(sel), "mean_predicted": round(sum(ps) / len(ps), 4),
                         "observed_suspicious_rate": round(sum(sel) / len(sel), 4)})
    brier = round(sum((p - a) ** 2 for p, a in calib) / len(calib), 4) if calib else None
    return {
        "verified_outcomes": len(outcomes),
        "note": "Live metrics use ONLY decisions with a human-verified outcome. Small samples are not statistically reliable.",
        "model_on_verified": _binary(model_pairs),
        "automated_decisions_on_verified": _binary(auto_pairs),
        "abstentions": abstained,
        "coverage": round(len(auto_pairs) / len(outcomes), 4) if outcomes else None,
        "calibration_bins": bins,
        "brier_score": brier,
        "confidence_when_correct": round(sum(conf_ok) / len(conf_ok), 4) if conf_ok else None,
        "confidence_when_incorrect": round(sum(conf_bad) / len(conf_bad), 4) if conf_bad else None,
        "history": history,
        "learned_reliability": learned_reliability(db),
        "offline_test": offline_metrics(),
        "system_evaluation": pipeline_metrics(),
    }


def dashboard_stats(db: Session) -> dict:
    decisions = list(db.scalars(select(Decision).order_by(Decision.created_at.desc())))
    by_decision = Counter(d.decision for d in decisions)
    by_boundary = Counter(d.trust_boundary for d in decisions)
    by_risk = Counter(d.risk_level for d in decisions)
    today = datetime.now(timezone.utc).date()
    days = [(today - timedelta(days=i)) for i in range(13, -1, -1)]
    per_day = Counter(d.created_at.date() for d in decisions)
    cat_counts = Counter(e.category for d in decisions for e in d.evidence if e.source != "model" and not e.duplicate_of)
    open_conflicts = sum(1 for d in decisions for c in d.conflicts if c.status == "open")
    outcomes = [d for d in decisions if d.outcome]
    return {
        "total_analyses": len(decisions),
        "high_risk": by_risk.get("high", 0) + by_risk.get("critical", 0),
        "review_required": sum(1 for d in decisions if d.review_status == "pending"),
        "verified_outcomes": len(outcomes),
        "open_conflicts": open_conflicts,
        "by_decision": {k: by_decision.get(k, 0) for k in ("APPROVE", "REJECT", "ESCALATE")},
        "by_boundary": {k: by_boundary.get(k, 0) for k in ("DECISION_AVAILABLE", "HUMAN_REVIEW_REQUIRED", "INSUFFICIENT_EVIDENCE")},
        "by_risk_level": {k: by_risk.get(k, 0) for k in ("low", "medium", "high", "critical")},
        "activity": [{"date": day.isoformat(), "count": per_day.get(day, 0)} for day in days],
        "evidence_categories": [{"category": k, "count": v} for k, v in cat_counts.most_common(10)],
        "recent": [decision_summary(d) for d in decisions[:8]],
        "avg_confidence": round(sum(d.decision_confidence for d in decisions) / len(decisions), 4) if decisions else None,
    }


# ----------------------------------------------------------------------------- graphs
def decision_graph(d: Decision) -> dict:
    """Nodes/edges for React Flow. `layer` lets the client lay out left -> right."""
    t = d.trace
    nodes, edges = [], []
    nodes.append({"id": "input", "kind": "input", "layer": 0, "label": "Original message",
                  "detail": d.input_text, "meta": d.input_metadata})
    sources = sorted({e["source"] for e in t["evidence"]})
    for s in sources:
        nodes.append({"id": f"src:{s}", "kind": "source", "layer": 1, "label": s.replace("_", " "),
                      "detail": {"message_body": "Text of the submitted message",
                                 "sender_metadata": "Metadata submitted with the message",
                                 "model": f"{t['model']['name']} v{t['model']['version']}"}.get(s, s)})
        edges.append({"id": f"e:input:{s}", "source": "input", "target": f"src:{s}", "kind": "provenance", "label": "provides"})
    for e in t["evidence"]:
        nodes.append({"id": e["id"], "kind": "model" if e["source"] == "model" else "evidence", "layer": 2,
                      "label": e["label"], "polarity": e["polarity"], "weight": e["effective_weight"],
                      "duplicate": bool(e.get("duplicate_of")), "status": e["verification_status"],
                      "detail": e["text_span"], "category": e["category"]})
        edges.append({"id": f"e:src:{e['id']}", "source": f"src:{e['source']}", "target": e["id"],
                      "kind": "provenance", "label": e["extraction_method"]})
        if e["source"] == "model":
            edges.append({"id": f"e:{e['id']}:dec", "source": e["id"], "target": "decision", "kind": e["polarity"],
                          "label": f"P={t['confidence']['model_probability']:.2f}"})
        elif e["effective_weight"] != 0:
            edges.append({"id": f"e:{e['id']}:dec", "source": e["id"], "target": "decision", "kind": e["polarity"],
                          "label": f"{e['effective_weight']:+.2f}"})
        if e.get("duplicate_of"):
            edges.append({"id": f"e:dup:{e['id']}", "source": e["id"], "target": e["duplicate_of"], "kind": "duplicate",
                          "label": "duplicate of"})
    for c in t["conflicts"]:
        nodes.append({"id": c["id"], "kind": "conflict", "layer": 3, "label": c["type"].replace("_", " "),
                      "severity": c["severity"], "detail": c["explanation"]})
        for eid in c["evidence_ids"]:
            edges.append({"id": f"e:{c['id']}:{eid}", "source": eid, "target": c["id"], "kind": "conflict", "label": "conflicts"})
        edges.append({"id": f"e:{c['id']}:pol", "source": c["id"], "target": "policy", "kind": "conflict", "label": "penalises"})
    res = t["policy"]["result"]
    decisive = next(c for c in res["checks"] if c.get("decisive"))
    nodes.append({"id": "policy", "kind": "policy", "layer": 4, "label": f"Policy {d.policy_version}",
                  "detail": f"Decisive: {decisive['id']} {decisive['name']}", "checks": res["checks"]})
    nodes.append({"id": "decision", "kind": "decision", "layer": 5, "label": d.decision,
                  "boundary": d.trust_boundary, "detail": d.explanation, "confidence": d.decision_confidence})
    edges.append({"id": "e:pol:dec", "source": "policy", "target": "decision", "kind": "policy", "label": decisive["id"]})
    return {"decision_id": d.id, "nodes": nodes, "edges": edges}


def overview_graph(db: Session, limit: int = 14) -> dict:
    """Data for the 3D intelligence core: recent decisions <-> evidence categories."""
    decisions = list(db.scalars(select(Decision).order_by(Decision.created_at.desc()).limit(limit)))
    cats: Counter = Counter()
    links = []
    for d in decisions:
        for e in d.evidence:
            if e.source == "model" or e.duplicate_of:
                continue
            cats[e.category] += 1
            links.append({"source": d.id, "target": f"cat:{e.category}", "polarity": e.polarity})
    from .engine.evidence import CATALOG
    return {
        "decisions": [{"id": d.id, "decision": d.decision, "boundary": d.trust_boundary, "risk": d.combined_risk,
                       "conflicts": len(d.conflicts), "preview": d.input_text[:80]} for d in decisions],
        "categories": [{"id": f"cat:{c}", "category": c, "label": CATALOG.get(c, (c,))[0], "count": n,
                        "polarity": CATALOG.get(c, ("", "risk"))[1]} for c, n in cats.items()],
        "links": [dict(t) for t in {tuple(sorted(link.items())) for link in links}],
    }
