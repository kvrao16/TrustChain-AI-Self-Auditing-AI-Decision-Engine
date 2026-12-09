"""
Confidence engine. Five quantities are kept deliberately SEPARATE:

1. model_probability   P(suspicious) from the ML model (raw logistic output, not separately calibrated).
2. evidence_quality    How trustworthy the rule evidence is (mean reliability of counted items).
3. completeness        Weighted share of the information checklist that is present.
4. decision_confidence How much the system trusts its own *decision* (heuristic, documented below).
5. uncertainty         1 - decision_confidence, reported with the model's own entropy.

decision_confidence is a transparent HEURISTIC score in [0, 1], not a probability:

    decisiveness = |combined_risk - 0.5| * 2           (how far from a coin flip)
    agreement    = 1 - |model_probability - rule_score| (do the two independent views agree?)
    raw          = 0.35*decisiveness + 0.20*agreement + 0.25*evidence_quality + 0.20*completeness
    decision_confidence = clamp(raw - conflict_penalty, 0, 1)
    conflict_penalty = sum(high 0.25, medium 0.12, low 0.05 per open conflict), max 0.6
"""
from __future__ import annotations

import math

STATUS_RELIABILITY = {
    "machine_checked": 0.85,   # a deterministic rule verified the span is present
    "unverified": 0.60,        # a user-supplied claim TrustChain could not confirm
    "human_verified": 1.00,
    "human_rejected": 0.00,
    "hypothetical": 0.80,
}
CONFLICT_PENALTY = {"high": 0.25, "medium": 0.12, "low": 0.05}
PRIOR_RELIABILITY = 0.8


def sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def assign_reliability(evidence: list[dict], learned: dict) -> None:
    """reliability = status base * learned category factor (from verified outcomes)."""
    cats = learned.get("categories", {})
    for ev in evidence:
        base = STATUS_RELIABILITY.get(ev["verification_status"], 0.6)
        learned_r = cats.get(ev["category"], {}).get("reliability", PRIOR_RELIABILITY)
        factor = max(0.25, min(1.25, learned_r / PRIOR_RELIABILITY))
        ev["reliability"] = round(min(1.0, base * factor), 4)


def assign_effective_weights(evidence: list[dict]) -> None:
    """Diminishing returns: within a category the strongest item counts fully,
    further distinct items count 50%, duplicates and rejected items 0%."""
    by_cat: dict[str, list[dict]] = {}
    for ev in evidence:
        by_cat.setdefault(ev["category"], []).append(ev)
    for items in by_cat.values():
        items.sort(key=lambda e: -abs(e["weight"]))
        counted = 0
        for ev in items:
            if ev.get("duplicate_of") or ev["verification_status"] == "human_rejected":
                mult = 0.0
            else:
                mult = 1.0 if counted == 0 else 0.5
                counted += 1
            ev["count_multiplier"] = mult
            ev["effective_weight"] = round(ev["weight"] * mult * ev["reliability"], 4)


def rule_score(evidence: list[dict]) -> tuple[float, float]:
    logit = sum(e["effective_weight"] for e in evidence)
    return round(sigmoid(logit), 4), round(logit, 4)


def combine(model_p: float, r_score: float, evidence: list[dict], learned: dict, policy: dict) -> dict:
    counted = [e for e in evidence if e["effective_weight"] != 0]
    model_rel = learned.get("model", {}).get("reliability", PRIOR_RELIABILITY)
    rule_rel = (sum(e["reliability"] for e in counted) / len(counted)) if counted else 0.5
    w_m = policy["model_weight"] * model_rel
    w_r = policy["rule_weight"] * rule_rel
    combined = (w_m * model_p + w_r * r_score) / (w_m + w_r)
    return {"combined_risk": round(combined, 4), "model_weight_effective": round(w_m, 4),
            "rule_weight_effective": round(w_r, 4), "model_reliability": round(model_rel, 4),
            "rule_reliability": round(rule_rel, 4),
            "formula": "combined = (w_model*P_model + w_rules*rule_score) / (w_model + w_rules); "
                       "w_model = policy.model_weight * learned model reliability; "
                       "w_rules = policy.rule_weight * mean reliability of counted evidence"}


def confidence(model_p: float, r_score: float, combined: float, evidence: list[dict],
               checks: list[dict], conflicts: list[dict]) -> dict:
    counted = [e for e in evidence if e["effective_weight"] != 0]
    quality = (sum(e["reliability"] for e in counted) / len(counted)) if counted else 0.0
    total_w = sum(c["weight"] for c in checks)
    completeness = (sum(c["weight"] for c in checks if c["present"]) / total_w) if total_w else 0.0
    decisiveness = abs(combined - 0.5) * 2
    agreement = 1 - abs(model_p - r_score)
    penalty = min(0.6, sum(CONFLICT_PENALTY[c["severity"]] for c in conflicts if c.get("status", "open") == "open"))
    raw = 0.35 * decisiveness + 0.20 * agreement + 0.25 * quality + 0.20 * completeness
    conf = max(0.0, min(1.0, raw - penalty))
    p = min(max(model_p, 1e-9), 1 - 1e-9)
    entropy = -(p * math.log2(p) + (1 - p) * math.log2(1 - p))
    return {
        "model_probability": round(model_p, 4),
        "rule_score": round(r_score, 4),
        "combined_risk": round(combined, 4),
        "evidence_quality": round(quality, 4),
        "completeness": round(completeness, 4),
        "decisiveness": round(decisiveness, 4),
        "agreement": round(agreement, 4),
        "conflict_penalty": round(penalty, 4),
        "decision_confidence": round(conf, 4),
        "uncertainty": round(1 - conf, 4),
        "model_entropy_bits": round(entropy, 4),
        "counted_evidence": len(counted),
        "calibration_note": "Model probability is the raw logistic-regression output (no separate calibration step). "
                            "Decision confidence is a documented heuristic, not a probability.",
        "formula": "confidence = clamp(0.35*decisiveness + 0.20*agreement + 0.25*evidence_quality + 0.20*completeness - conflict_penalty, 0, 1)",
    }
