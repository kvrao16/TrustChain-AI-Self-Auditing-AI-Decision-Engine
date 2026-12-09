"""
Decision policy and Trust Boundary.

Outputs
  decision:        APPROVE  - treat the message as legitimate
                   REJECT   - treat the message as fraudulent (block / warn user)
                   ESCALATE - do not decide automatically; route to a human
  trust_boundary:  DECISION_AVAILABLE | HUMAN_REVIEW_REQUIRED | INSUFFICIENT_EVIDENCE

Every check is evaluated and recorded (even after a decisive one) so the audit
trail shows the full policy picture. The FIRST triggered check in the order
below decides. Thresholds live in a versioned policy configuration.
"""
from __future__ import annotations

DEFAULT_POLICY: dict = {
    "reject_threshold": 0.75,
    "approve_threshold": 0.30,
    "clean_approve_max_model_p": 0.10,
    "clean_approve_min_completeness": 0.30,
    "min_confidence_auto": 0.55,
    "min_completeness_approve": 0.60,
    "insufficient_completeness": 0.40,
    "min_independent_risk_evidence": 2,
    "disagreement_gap": 0.40,
    "escalate_on_high_conflict": True,
    "model_weight": 0.5,
    "rule_weight": 0.5,
    "high_risk_action": "REJECT",
    "trusted_domains": ["aurorabank.example", "meridianbank.example", "keystonecu.example",
                        "harborsavings.example", "lumenpay.example"],
}

POLICY_SCHEMA_DOC = {
    "reject_threshold": "combined risk at/above which the high-risk action may be taken",
    "approve_threshold": "combined risk at/below which the message may be approved",
    "clean_approve_max_model_p": "clean-message path: model P(suspicious) must be at or below this",
    "clean_approve_min_completeness": "clean-message path: minimum completeness (applies only when the message makes no financial claim and has no link)",
    "min_confidence_auto": "minimum decision confidence for any automatic APPROVE/REJECT",
    "min_completeness_approve": "minimum information completeness for an automatic APPROVE",
    "insufficient_completeness": "below this completeness (and with an indecisive risk) the system abstains",
    "min_independent_risk_evidence": "distinct rule-based risk evidence categories needed before a REJECT - the model alone is never enough",
    "disagreement_gap": "model vs rule-score gap that counts as a disagreement conflict",
    "escalate_on_high_conflict": "escalate whenever an open high-severity conflict exists",
    "model_weight": "relative weight of the ML model in combined risk",
    "rule_weight": "relative weight of rule evidence in combined risk",
    "high_risk_action": "action for confirmed high risk: REJECT or ESCALATE",
    "trusted_domains": "domains treated as official (fictional .example domains in this prototype)",
}


def evaluate(conf: dict, evidence: list[dict], conflicts: list[dict], checks: list[dict], policy: dict) -> dict:
    combined = conf["combined_risk"]
    confidence = conf["decision_confidence"]
    completeness = conf["completeness"]
    independent = [e for e in evidence if e["source"] not in ("model",) and e["effective_weight"] != 0]
    # "independent" risk evidence = distinct categories (three urgency phrases are one kind of evidence)
    risk_items = sorted({e["category"] for e in independent if e["polarity"] == "risk"})
    high_conflicts = [c for c in conflicts if c["severity"] == "high" and c.get("status", "open") == "open"]
    disagreement = [c for c in conflicts if c["type"] == "model_rule_disagreement"]
    missing = [c["label"] for c in checks if not c["present"]]

    results: list[dict] = []

    def check(cid: str, name: str, triggered: bool, detail: str, decision: str | None = None,
              boundary: str | None = None) -> None:
        results.append({"id": cid, "name": name, "triggered": bool(triggered), "detail": detail,
                        "decision": decision if triggered else None, "boundary": boundary if triggered else None})

    check("P1", "Sufficient evidence",
          not independent or (completeness < policy["insufficient_completeness"] and abs(combined - 0.5) * 2 < 0.5),
          f"{len(independent)} independent evidence item(s); completeness {completeness:.2f} "
          f"(abstain below {policy['insufficient_completeness']} when risk is indecisive). Missing: {', '.join(missing) or 'none'}.",
          "ESCALATE", "INSUFFICIENT_EVIDENCE")
    check("P2", "No unresolved high-severity conflict",
          policy["escalate_on_high_conflict"] and bool(high_conflicts),
          f"{len(high_conflicts)} open high-severity conflict(s).", "ESCALATE", "HUMAN_REVIEW_REQUIRED")
    check("P3", "Model and rules agree", bool(disagreement),
          f"Model P={conf['model_probability']:.2f}, rule score={conf['rule_score']:.2f}, gap allowed < {policy['disagreement_gap']}.",
          "ESCALATE", "HUMAN_REVIEW_REQUIRED")

    hi = combined >= policy["reject_threshold"]
    hi_ok = len(risk_items) >= policy["min_independent_risk_evidence"] and confidence >= policy["min_confidence_auto"]
    check("P4", "High-risk decision gate", hi,
          f"Combined risk {combined:.2f} vs threshold {policy['reject_threshold']}; {len(risk_items)} independent risk categor(ies) "
          f"(need {policy['min_independent_risk_evidence']}); confidence {confidence:.2f} (need {policy['min_confidence_auto']}). "
          + ("Gate passed." if hi_ok else "Gate NOT passed: the prediction is not independently supported strongly enough for an automatic action."),
          policy["high_risk_action"] if hi_ok else "ESCALATE",
          "DECISION_AVAILABLE" if hi_ok and policy["high_risk_action"] == "REJECT" else "HUMAN_REVIEW_REQUIRED")
    lo = combined <= policy["approve_threshold"]
    # Clean-message path: nothing to verify (no financial/organisation claim, no link reference), no risk
    # indicator at all, and a very confident model. Messages claiming to be from a bank never use this path.
    claims_to_verify = any(c["key"] in ("organisation_claim", "link_destination") for c in checks)
    clean = (not risk_items and not claims_to_verify
             and conf["model_probability"] <= policy.get("clean_approve_max_model_p", 0.10)
             and completeness >= policy.get("clean_approve_min_completeness", 0.30))
    lo_ok = (completeness >= policy["min_completeness_approve"] or clean) and confidence >= policy["min_confidence_auto"]
    check("P5", "Low-risk approval gate", lo,
          f"Combined risk {combined:.2f} vs threshold {policy['approve_threshold']}; completeness {completeness:.2f} "
          f"(need {policy['min_completeness_approve']}); confidence {confidence:.2f} (need {policy['min_confidence_auto']}). "
          + ("Gate passed" + (" via the clean-message path (no claims to verify, no risk indicators, model very confident)." if clean and completeness < policy["min_completeness_approve"] else ".")
             if lo_ok else "Gate NOT passed: too little verified context to approve automatically."),
          "APPROVE" if lo_ok else "ESCALATE",
          "DECISION_AVAILABLE" if lo_ok else ("INSUFFICIENT_EVIDENCE" if completeness < policy["min_completeness_approve"] else "HUMAN_REVIEW_REQUIRED"))
    check("P6", "Uncertain risk band", not hi and not lo,
          f"Combined risk {combined:.2f} lies between {policy['approve_threshold']} and {policy['reject_threshold']}.",
          "ESCALATE", "HUMAN_REVIEW_REQUIRED")

    decisive = next(r for r in results if r["triggered"])
    decisive["decisive"] = True
    return {"decision": decisive["decision"], "trust_boundary": decisive["boundary"],
            "decisive_check": decisive["id"], "checks": results}


def risk_level(combined: float) -> str:
    return "critical" if combined >= 0.85 else "high" if combined >= 0.65 else "medium" if combined >= 0.35 else "low"
