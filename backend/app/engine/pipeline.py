"""
The TrustChain decision pipeline (pure functions, no database access):

  input -> evidence extraction -> ML inference -> duplicate check -> reliability
        -> rule score -> conflict detection -> missing-information check
        -> confidence -> policy -> decision + explanation -> machine-readable trace

`run` is used for live analysis, Sensitivity Lab simulations and Replay
re-execution, so all three go through exactly the same engine.
"""
from __future__ import annotations

import copy
import time
from datetime import datetime, timezone

from . import confidence as conf_mod
from . import conflicts as conflict_mod
from . import evidence as ev_mod
from . import policy as policy_mod
from .classifier import Classifier

TRACE_SCHEMA = "trustchain.decision-trace/v1"


def _model_evidence(model_out, classifier: Classifier) -> dict:
    p = model_out.probability
    top = ", ".join(f"'{c['feature']}' ({c['contribution']:+.2f})" for c in model_out.contributions[:4])
    ev = ev_mod.make_evidence(
        "credential_request", f"P(suspicious) = {p:.3f}", None, None, source="model",
        source_detail=f"{classifier.name} v{classifier.version}", method="tfidf_logreg_inference",
        status="model_output",
        explanation=f"The ML model estimated P(suspicious)={p:.3f} (log-odds {model_out.log_odds:+.2f}). "
                    f"Largest feature contributions: {top or 'none (no known vocabulary)'}. "
                    "This is a statistical estimate learned from training data, not verified fact.")
    ev.update({"category": "model_prediction", "label": "ML model prediction",
               "polarity": "risk" if p >= 0.5 else "legitimacy", "topic": "model", "weight": 0.0,
               "fingerprint": ev_mod.fingerprint("model_prediction", model_out.normalized_text)})
    return ev


def explain(decision: str, boundary: str, conf: dict, evidence: list[dict], conflicts: list[dict],
            checks: list[dict], policy_result: dict) -> str:
    counted = sorted([e for e in evidence if e["effective_weight"] != 0], key=lambda e: -abs(e["effective_weight"]))
    risk = [e["label"] for e in counted if e["polarity"] == "risk"][:4]
    legit = [e["label"] for e in counted if e["polarity"] == "legitimacy"][:3]
    decisive = next(c for c in policy_result["checks"] if c.get("decisive"))
    parts = [
        f"Decision {decision} ({boundary.replace('_', ' ').lower()}).",
        f"Combined risk {conf['combined_risk']:.2f} from model probability {conf['model_probability']:.2f} "
        f"and rule-evidence score {conf['rule_score']:.2f}.",
    ]
    if risk:
        parts.append("Risk indicators: " + "; ".join(risk) + ".")
    if legit:
        parts.append("Legitimacy indicators: " + "; ".join(legit) + ".")
    if conflicts:
        parts.append(f"{len(conflicts)} conflict(s) detected, e.g. {conflicts[0]['explanation']}")
    missing = [c["label"] for c in checks if not c["present"]]
    if missing:
        parts.append("Missing information: " + ", ".join(missing) + ".")
    parts.append(f"Decisive policy check {decisive['id']} '{decisive['name']}': {decisive['detail']}")
    parts.append(f"Decision confidence {conf['decision_confidence']:.2f} (heuristic, see trace).")
    return " ".join(parts)


def plain_summary(decision: str, boundary: str, conf: dict, evidence: list[dict], conflicts: list[dict],
                  checks: list[dict]) -> str:
    """A short explanation in everyday language for non-technical readers."""
    counted = sorted([e for e in evidence if e["effective_weight"] != 0 and e["source"] != "model"],
                     key=lambda e: -abs(e["effective_weight"]))
    risk = [e["label"].lower() for e in counted if e["polarity"] == "risk"][:3]
    legit = [e["label"].lower() for e in counted if e["polarity"] == "legitimacy"][:2]
    missing = [c["label"].lower() for c in checks if not c["present"]][:3]
    p = conf["model_probability"]
    model_view = ("very likely suspicious" if p >= 0.9 else "probably suspicious" if p >= 0.5
                  else "probably legitimate" if p > 0.1 else "very likely legitimate")
    if decision == "REJECT":
        head = "This message looks like a scam, so TrustChain recommends blocking it."
    elif decision == "APPROVE":
        head = "This message looks safe, so TrustChain lets it through."
    elif boundary == "INSUFFICIENT_EVIDENCE":
        head = "TrustChain does not have enough information to decide, so a person should check this message."
    else:
        head = "The signals disagree, so TrustChain refuses to decide on its own and asks a person to review it."
    parts = [head, f"The AI model thinks it is {model_view} ({p:.0%})."]
    if risk:
        parts.append("Warning signs: " + ", ".join(risk) + ".")
    if legit:
        parts.append("Reassuring signs: " + ", ".join(legit) + ".")
    if conflicts:
        parts.append(f"{len(conflicts)} piece(s) of evidence contradict each other.")
    if missing and decision == "ESCALATE":
        parts.append("Missing: " + ", ".join(missing) + ".")
    return " ".join(parts)


def run(text: str, metadata: dict, policy: dict, learned: dict, classifier: Classifier,
        evidence_override: list[dict] | None = None) -> dict:
    started = time.perf_counter()
    trusted = policy["trusted_domains"]
    model_out = classifier.predict(text)
    if evidence_override is None:
        text_items = ev_mod.extract_text_evidence(text, trusted)
        evidence = text_items + ev_mod.clean_scan_evidence(text_items) + ev_mod.extract_metadata_evidence(text, metadata, trusted)
    else:
        evidence = [copy.deepcopy(e) for e in evidence_override]
        for e in evidence:
            e.pop("duplicate_of", None)
            e.pop("duplicate_reason", None)
    ev_mod.mark_duplicates(evidence)
    evidence.append(_model_evidence(model_out, classifier))

    conf_mod.assign_reliability(evidence, learned)
    for e in evidence:
        if e["source"] == "model":
            e["reliability"] = learned.get("model", {}).get("reliability", conf_mod.PRIOR_RELIABILITY)
    conf_mod.assign_effective_weights(evidence)
    r_score, r_logit = conf_mod.rule_score(evidence)
    combo = conf_mod.combine(model_out.probability, r_score, evidence, learned, policy)
    conflicts = conflict_mod.detect(evidence, model_out.probability, r_score, policy)
    checks = ev_mod.assess_missing(text, metadata, evidence)
    conf = conf_mod.confidence(model_out.probability, r_score, combo["combined_risk"], evidence, checks, conflicts)
    conf.update({"rule_logit": r_logit, "combination": combo})
    pol = policy_mod.evaluate(conf, evidence, conflicts, checks, policy)
    radar = conflict_mod.radar(evidence, checks, conf["combined_risk"])
    explanation = explain(pol["decision"], pol["trust_boundary"], conf, evidence, conflicts, checks, pol)
    summary = plain_summary(pol["decision"], pol["trust_boundary"], conf, evidence, conflicts, checks)
    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)

    return {
        "schema": TRACE_SCHEMA,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "input": {"text": text, "metadata": metadata},
        "model": {**classifier.info(), "probability": model_out.probability, "label": model_out.label,
                  "log_odds": model_out.log_odds, "intercept": model_out.intercept,
                  "top_contributions": model_out.contributions, "normalized_text": model_out.normalized_text},
        "evidence": evidence,
        "conflicts": conflicts,
        "information_checks": checks,
        "radar": radar,
        "confidence": conf,
        "policy": {"config": policy, "result": pol},
        "learned_reliability_snapshot": learned,
        "decision": pol["decision"],
        "trust_boundary": pol["trust_boundary"],
        "risk_level": policy_mod.risk_level(conf["combined_risk"]),
        "explanation": explanation,
        "plain_summary": summary,
        "latency_ms": elapsed_ms,
    }


def mask_spans(text: str, spans: list[tuple[int, int]]) -> str:
    """Remove the given character spans from the text (for re-scoring the model)."""
    out = text
    for start, end in sorted(spans, reverse=True):
        out = out[:start] + " " + out[end:]
    return " ".join(out.split())


def simulate(original_trace: dict, exclude_ids: list[str], add_categories: list[str],
             metadata_overrides: dict, policy_overrides: dict, classifier: Classifier, rescore_model: bool = True) -> dict:
    """HYPOTHETICAL re-evaluation. Never touches the stored decision."""
    text = original_trace["input"]["text"]
    metadata = {**original_trace["input"]["metadata"], **{k: v for k, v in metadata_overrides.items() if v is not None}}
    policy = {**original_trace["policy"]["config"], **policy_overrides}
    learned = original_trace["learned_reliability_snapshot"]

    base = [e for e in original_trace["evidence"] if e["source"] not in ("model", "sender_metadata")]
    removed = [e for e in original_trace["evidence"] if e["id"] in set(exclude_ids)]
    kept = [e for e in base if e["id"] not in set(exclude_ids)]
    if metadata_overrides:
        meta_ev = ev_mod.extract_metadata_evidence(text, metadata, policy["trusted_domains"])
    else:
        meta_ev = [e for e in original_trace["evidence"] if e["source"] == "sender_metadata"]
    meta_ev = [e for e in meta_ev if e["id"] not in set(exclude_ids)]
    added = [ev_mod.hypothetical_evidence(c) for c in add_categories]

    sim_text = text
    if rescore_model:
        spans = [(e["span_start"], e["span_end"]) for e in removed
                 if e.get("span_start") is not None and e["source"] == "message_body"]
        sim_text = mask_spans(text, spans)
    result = run(sim_text, metadata, policy, learned, classifier, evidence_override=kept + meta_ev + added)

    o, s = original_trace, result
    changed = o["decision"] != s["decision"] or o["trust_boundary"] != s["trust_boundary"]
    o_checks = {c["id"]: c for c in o["policy"]["result"]["checks"]}
    def state(c: dict) -> str:
        return f"{c['decision']} ({c['boundary'].replace('_', ' ').lower()})" if c["triggered"] else "not triggered"

    policy_changes = [
        {"id": c["id"], "name": c["name"], "before": state(o_checks[c["id"]]), "after": state(c)}
        for c in s["policy"]["result"]["checks"]
        if c["id"] in o_checks and state(o_checks[c["id"]]) != state(c)
    ]
    oc, sc = o["confidence"], s["confidence"]
    reason = []
    if o["policy"]["result"]["decisive_check"] != s["policy"]["result"]["decisive_check"]:
        reason.append(f"The decisive policy check moved from {o['policy']['result']['decisive_check']} "
                      f"to {s['policy']['result']['decisive_check']}.")
    reason.append(f"Combined risk {oc['combined_risk']:.2f} -> {sc['combined_risk']:.2f}; "
                  f"model probability {oc['model_probability']:.3f} -> {sc['model_probability']:.3f}; "
                  f"rule score {oc['rule_score']:.2f} -> {sc['rule_score']:.2f}; "
                  f"confidence {oc['decision_confidence']:.2f} -> {sc['decision_confidence']:.2f}.")
    if not changed:
        reason.append("The decision did not change: the remaining evidence still satisfies the same policy gate.")
    return {
        "hypothetical": True,
        "notice": "HYPOTHETICAL SIMULATION - the original audit record is unchanged.",
        "modifications": {"excluded_evidence": [{"id": e["id"], "label": e["label"], "span": e["text_span"]} for e in removed],
                          "added_hypothetical": add_categories, "metadata_overrides": metadata_overrides,
                          "policy_overrides": policy_overrides, "model_rescored_on_text": sim_text if rescore_model else None},
        "original": {"decision": o["decision"], "trust_boundary": o["trust_boundary"], "confidence": oc,
                     "decisive_check": o["policy"]["result"]["decisive_check"], "conflicts": len(o["conflicts"])},
        "simulated": {"decision": s["decision"], "trust_boundary": s["trust_boundary"], "confidence": sc,
                      "decisive_check": s["policy"]["result"]["decisive_check"], "conflicts": len(s["conflicts"]),
                      "evidence": s["evidence"], "policy_checks": s["policy"]["result"]["checks"],
                      "explanation": s["explanation"]},
        "delta": {"model_probability": round(sc["model_probability"] - oc["model_probability"], 4),
                  "rule_score": round(sc["rule_score"] - oc["rule_score"], 4),
                  "combined_risk": round(sc["combined_risk"] - oc["combined_risk"], 4),
                  "decision_confidence": round(sc["decision_confidence"] - oc["decision_confidence"], 4)},
        "decision_changed": changed,
        "policy_changes": policy_changes,
        "why": " ".join(reason),
    }


def compare_for_replay(stored: dict, rerun: dict) -> dict:
    """Compare a stored trace with a re-execution of the same inputs."""
    def ev_key(t):
        return sorted((e["category"], e["text_span"]) for e in t["evidence"])
    fields = {
        "decision": (stored["decision"], rerun["decision"]),
        "trust_boundary": (stored["trust_boundary"], rerun["trust_boundary"]),
        "model_probability": (stored["confidence"]["model_probability"], rerun["confidence"]["model_probability"]),
        "combined_risk": (stored["confidence"]["combined_risk"], rerun["confidence"]["combined_risk"]),
        "decision_confidence": (stored["confidence"]["decision_confidence"], rerun["confidence"]["decision_confidence"]),
        "evidence_set": (len(stored["evidence"]), len(rerun["evidence"])),
    }
    matches = {k: (abs(a - b) < 1e-6 if isinstance(a, float) else a == b) for k, (a, b) in fields.items()}
    matches["evidence_set"] = ev_key(stored) == ev_key(rerun)
    return {"reproduced": all(matches.values()), "fields": {k: {"stored": v[0], "replayed": v[1], "match": matches[k]}
                                                          for k, v in fields.items()}}
