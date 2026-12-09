"""
Evidence Conflict Radar.

Conflicts are found with TRANSPARENT rules (no claim of general natural-language
contradiction detection):

1. Named contradiction pairs - specific combinations that cannot both be true
   for a genuine message (e.g. "never share your OTP" + "share your OTP").
2. Topic contradictions - risk and legitimacy evidence about the SAME aspect
   (identity, link, request, tone) of the message.
3. Model / rule disagreement - the ML model and the rule evidence point in
   different directions by more than the policy's disagreement gap.

Duplicates are detected in evidence.mark_duplicates (exact fingerprint or
character-trigram similarity).
"""
from __future__ import annotations

from .evidence import new_id

NAMED_PAIRS = [
    ("security_disclaimer", "credential_request", "high",
     "The message warns never to share secrets, yet also asks for one - a known social-engineering pattern used to appear genuine."),
    ("verified_sender", "credential_request", "high",
     "The sender is claimed to be verified, but verified institutions do not request secrets by message. Either the verification claim or the request is not genuine."),
    ("verified_sender", "suspicious_link", "high",
     "The sender is claimed to be verified, but the link has phishing characteristics."),
    ("sender_domain_match", "suspicious_link", "high",
     "The sender's email domain is trusted, but the message links to a suspicious host."),
    ("official_domain_link", "suspicious_link", "medium",
     "The message contains both a trusted-domain link and a suspicious link."),
    ("official_domain_link", "credential_request", "medium",
     "A trusted-domain link is present, but the message itself asks for secrets."),
]


def _severity(a: dict, b: dict) -> str:
    m = min(abs(a["effective_weight"]), abs(b["effective_weight"]))
    return "high" if m >= 1.0 else "medium" if m >= 0.45 else "low"


def detect(evidence: list[dict], model_p: float, rule_score: float, policy: dict) -> list[dict]:
    active = [e for e in evidence if e["effective_weight"] != 0 and e["source"] != "model"]
    by_cat: dict[str, dict] = {}
    for e in active:
        if e["category"] not in by_cat or abs(e["effective_weight"]) > abs(by_cat[e["category"]]["effective_weight"]):
            by_cat[e["category"]] = e

    conflicts: list[dict] = []
    covered: set[tuple[str, str]] = set()
    for a_cat, b_cat, sev, why in NAMED_PAIRS:
        if a_cat in by_cat and b_cat in by_cat:
            a, b = by_cat[a_cat], by_cat[b_cat]
            covered.add((a["topic"], b["topic"]))
            conflicts.append({"id": new_id("CF"), "type": "contradiction", "severity": sev,
                              "rule": f"named_pair:{a_cat}+{b_cat}", "evidence_ids": [a["id"], b["id"]],
                              "explanation": why, "status": "open"})

    topics = {e["topic"] for e in active}
    for topic in sorted(topics):
        risk = [e for e in active if e["topic"] == topic and e["polarity"] == "risk"]
        legit = [e for e in active if e["topic"] == topic and e["polarity"] == "legitimacy"]
        if not risk or not legit or (topic, topic) in covered:
            continue
        a = max(risk, key=lambda e: abs(e["effective_weight"]))
        b = max(legit, key=lambda e: abs(e["effective_weight"]))
        if any({a["id"], b["id"]} == set(c["evidence_ids"]) for c in conflicts):
            continue
        conflicts.append({"id": new_id("CF"), "type": "contradiction", "severity": _severity(a, b),
                          "rule": f"topic_contradiction:{topic}", "evidence_ids": [a["id"], b["id"]],
                          "explanation": f"Within the '{topic}' aspect, '{a['label']}' points to risk while "
                                         f"'{b['label']}' points to legitimacy.", "status": "open"})

    gap = abs(model_p - rule_score)
    if active and gap >= policy["disagreement_gap"] and (model_p - 0.5) * (rule_score - 0.5) < 0:
        model_ev = next((e for e in evidence if e["source"] == "model"), None)
        conflicts.append({"id": new_id("CF"), "type": "model_rule_disagreement",
                          "severity": "high" if gap >= 0.6 else "medium",
                          "rule": "model_vs_rules_gap",
                          "evidence_ids": ([model_ev["id"]] if model_ev else []),
                          "explanation": f"The ML model estimates P(suspicious)={model_p:.2f} but the rule evidence scores "
                                         f"{rule_score:.2f} (gap {gap:.2f} >= policy {policy['disagreement_gap']}). "
                                         "The two independent views point in opposite directions.",
                          "status": "open"})
    return conflicts


def radar(evidence: list[dict], checks: list[dict], combined_risk: float) -> dict:
    """Classify each item relative to the system's overall risk direction."""
    direction = "risk" if combined_risk >= 0.5 else "legitimacy"
    out = {"direction": direction, "supporting": [], "contradicting": [], "duplicate": [], "unverified": [],
           "missing": [c for c in checks if not c["present"]]}
    for e in evidence:
        if e.get("duplicate_of"):
            out["duplicate"].append(e["id"])
            continue
        if e["source"] != "model" and e["verification_status"] in ("unverified", "hypothetical"):
            out["unverified"].append(e["id"])
        if e["effective_weight"] == 0 and e["source"] != "model":
            continue
        (out["supporting"] if e["polarity"] == direction else out["contradicting"]).append(e["id"])
    return out
