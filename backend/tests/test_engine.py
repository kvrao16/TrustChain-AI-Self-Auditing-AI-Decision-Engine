"""Unit tests for the pure decision engine (no HTTP, no database)."""
from app.config import MODEL_PATH
from app.engine import evidence as ev
from app.engine.classifier import Classifier
from app.engine.pipeline import mask_spans, run
from app.engine.policy import DEFAULT_POLICY

CLF = Classifier(MODEL_PATH)
TRUSTED = DEFAULT_POLICY["trusted_domains"]


def cats(items):
    return {e["category"] for e in items}


def test_model_probability_is_valid_and_explained():
    out = CLF.predict("URGENT verify your password now at bit.ly/abc")
    assert 0.0 <= out.probability <= 1.0
    assert out.contributions, "linear contributions should be returned"
    # exactness of logistic-regression decomposition (top-k is a subset, so only check sign/type)
    assert all(c["direction"] in ("suspicious", "legitimate") for c in out.contributions)


def test_url_analysis_flags():
    cat, flags = ev.analyze_url("http://aurorabank-secure-login.example/x", TRUSTED)
    assert cat == "suspicious_link" and any("look-alike" in f for f in flags) and any("http://" in f for f in flags)
    assert ev.analyze_url("https://aurorabank.example/app", TRUSTED)[0] == "official_domain_link"
    assert ev.analyze_url("bit.ly/xyz", TRUSTED)[0] == "suspicious_link"
    assert ev.analyze_url("http://192.168.1.4/login", TRUSTED)[0] == "suspicious_link"
    assert ev.analyze_url("https://news.example/story", TRUSTED)[0] == "unverified_link"


def test_credential_request_vs_disclaimer():
    req = ev.extract_text_evidence("Please share the OTP sent to your phone.", TRUSTED)
    assert "credential_request" in cats(req)
    disc = ev.extract_text_evidence("Never share your OTP with anyone.", TRUSTED)
    assert "security_disclaimer" in cats(disc) and "credential_request" not in cats(disc)
    neutral = ev.extract_text_evidence("Your OTP for the payment is 123456.", TRUSTED)
    assert "credential_request" not in cats(neutral)


def test_url_dot_does_not_split_sentence():
    items = ev.extract_text_evidence("Login at http://x-verify.example/a and enter your password now.", TRUSTED)
    cred = next(e for e in items if e["category"] == "credential_request")
    assert cred["text_span"].startswith("Login at")


def test_email_domain_not_treated_as_link():
    items = ev.extract_text_evidence("Contact support@aurorabank.example for help.", TRUSTED)
    assert not any(e["topic"] == "link" for e in items)


def test_duplicate_detection():
    items = ev.extract_text_evidence("URGENT! urgent! Act now.", TRUSTED)
    ev.mark_duplicates(items)
    urg = [e for e in items if e["category"] == "urgency"]
    assert len(urg) == 3
    assert sum(1 for e in urg if e["duplicate_of"]) == 1  # 'URGENT' vs 'urgent' identical after normalisation


def test_duplicates_carry_zero_weight():
    t = run("URGENT urgent URGENT verify your password at bit.ly/x", {}, DEFAULT_POLICY, {}, CLF)
    dups = [e for e in t["evidence"] if e.get("duplicate_of")]
    assert dups and all(e["effective_weight"] == 0 for e in dups)


def test_missing_information_detected():
    t = run("Click the link to see your account update.", {}, DEFAULT_POLICY, {}, CLF)
    missing = {c["key"] for c in t["information_checks"] if not c["present"]}
    assert {"sender_identity", "sender_verification", "link_destination"} <= missing


def test_casual_message_uses_clean_path():
    # nothing to verify, no risk indicator, confident model -> approved, with a recorded clean-scan item
    t = run("ok see you at 5 then", {}, DEFAULT_POLICY, {}, CLF)
    assert t["decision"] == "APPROVE"
    assert any(e["category"] == "clean_scan" for e in t["evidence"])
    p5 = next(c for c in t["policy"]["result"]["checks"] if c["id"] == "P5")
    assert "clean-message path" in p5["detail"]


def test_unverifiable_financial_claim_abstains():
    # claims a financial context but nothing can be verified -> must NOT use the clean path
    t = run("Your account statement update is ready, details to follow.", {}, DEFAULT_POLICY, {}, CLF)
    assert t["decision"] == "ESCALATE" and t["trust_boundary"] == "INSUFFICIENT_EVIDENCE"


def test_clean_scan_absent_when_risk_found():
    t = run("Share your OTP now", {}, DEFAULT_POLICY, {}, CLF)
    assert not any(e["category"] == "clean_scan" for e in t["evidence"])


def test_model_alone_cannot_reject():
    # model may score this as spam, but with no rule evidence the policy must not auto-reject
    t = run("FREE entry txt WIN to 80086 now", {}, DEFAULT_POLICY, {}, CLF)
    assert t["decision"] != "REJECT" or sum(
        1 for e in t["evidence"] if e["source"] != "model" and e["polarity"] == "risk" and e["effective_weight"]) >= 2


def test_confidence_components_are_separate_and_bounded():
    t = run("Your account is suspended. Verify your password at bit.ly/q immediately.",
            {"sender_verified": "unverified", "sender": "x", "channel": "sms"}, DEFAULT_POLICY, {}, CLF)
    c = t["confidence"]
    for k in ("model_probability", "rule_score", "combined_risk", "evidence_quality", "completeness",
              "decision_confidence", "uncertainty"):
        assert 0.0 <= c[k] <= 1.0, k
    assert abs(c["decision_confidence"] + c["uncertainty"] - 1.0) < 1e-6


def test_learned_reliability_changes_confidence():
    text = "Your account is suspended. Verify your password at bit.ly/q immediately."
    md = {"sender_verified": "unverified", "sender": "x", "channel": "sms"}
    base = run(text, md, DEFAULT_POLICY, {}, CLF)
    weak = run(text, md, DEFAULT_POLICY, {"model": {"reliability": 0.3},
                                          "categories": {"urgency": {"reliability": 0.2}}}, CLF)
    u_base = next(e for e in base["evidence"] if e["category"] == "urgency")["reliability"]
    u_weak = next(e for e in weak["evidence"] if e["category"] == "urgency")["reliability"]
    assert u_weak < u_base
    assert weak["confidence"]["combination"]["model_weight_effective"] < base["confidence"]["combination"]["model_weight_effective"]


def test_mask_spans():
    assert mask_spans("abc DEF ghi", [(4, 7)]) == "abc ghi"
