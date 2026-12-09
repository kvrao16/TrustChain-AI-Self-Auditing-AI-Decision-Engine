"""Integration tests through the real HTTP API and a temporary SQLite database."""
from conftest import scenario


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["model_loaded"] is True


def test_empty_and_invalid_input(client):
    assert client.post("/api/analyze", json={"text": ""}).status_code == 422
    assert client.post("/api/analyze", json={"text": "    "}).status_code == 422
    assert client.post("/api/analyze", json={}).status_code == 422
    assert client.post("/api/analyze", json={"text": "x" * 6000}).status_code == 422
    r = client.post("/api/analyze", json={"text": "hello there", "channel": "carrier-pigeon"})
    assert r.status_code == 422 and r.json()["errors"][0]["field"] == "channel"
    assert client.get("/api/decisions/DEC-NOPE").status_code == 404


def test_scenario_a_suspicious_rejected(analyze):
    d = analyze(scenario("A"))
    assert d["decision"] == "REJECT" and d["trust_boundary"] == "DECISION_AVAILABLE"
    cats = {e["category"] for e in d["evidence"]}
    assert {"suspicious_link", "credential_request", "urgency", "unverified_sender", "model_prediction"} <= cats
    assert d["model_probability"] > 0.5


def test_scenario_b_insufficient_evidence(analyze):
    d = analyze(scenario("B"))
    assert d["decision"] == "ESCALATE" and d["trust_boundary"] == "INSUFFICIENT_EVIDENCE"
    assert d["review_status"] == "pending"


def test_scenario_c_conflicts_require_human(analyze):
    d = analyze(scenario("C"))
    assert d["decision"] == "ESCALATE" and d["trust_boundary"] == "HUMAN_REVIEW_REQUIRED"
    rules = {c["rule"] for c in d["conflicts"]}
    assert "named_pair:security_disclaimer+credential_request" in rules
    assert any(c["severity"] == "high" for c in d["conflicts"])


def test_low_risk_approved(analyze):
    d = analyze(scenario("D"))
    assert d["decision"] == "APPROVE" and d["risk_level"] == "low"


def test_audit_record_and_trace_export(client, analyze):
    d = analyze(scenario("A"))
    r = client.get(f"/api/decisions/{d['id']}/trace")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    t = r.json()["trace"]
    assert t["schema"] == "trustchain.decision-trace/v1"
    for key in ("input", "model", "evidence", "conflicts", "confidence", "policy", "decision", "explanation"):
        assert key in t
    events = client.get("/api/audit/events", params={"decision_id": d["id"]}).json()
    assert any(e["event_type"] == "decision_created" for e in events)
    assert client.get("/api/audit/verify").json()["valid"] is True


def test_sensitivity_simulation_does_not_modify_record(client, analyze):
    d = analyze(scenario("A"))
    remove = [e["id"] for e in d["evidence"] if e["category"] in ("suspicious_link", "credential_request", "unverified_sender",
                                                                 "threat_consequence")]
    r = client.post(f"/api/decisions/{d['id']}/simulate", json={"exclude_evidence_ids": remove})
    assert r.status_code == 200, r.text
    sim = r.json()
    assert sim["hypothetical"] is True
    assert sim["original"]["decision"] == "REJECT"
    assert sim["delta"]["model_probability"] < 0  # model re-scored on text without those spans
    assert sim["decision_changed"] is True
    after = client.get(f"/api/decisions/{d['id']}").json()
    assert after["decision"] == "REJECT" and len(after["simulations"]) == 1


def test_sensitivity_add_evidence_and_validation(client, analyze):
    d = analyze(scenario("B"))
    r = client.post(f"/api/decisions/{d['id']}/simulate",
                    json={"add_evidence_categories": ["verified_sender", "official_domain_link"],
                          "save": False})
    assert r.status_code == 200
    assert any(e["source"] == "hypothetical" for e in r.json()["simulated"]["evidence"])
    assert client.post(f"/api/decisions/{d['id']}/simulate", json={"add_evidence_categories": ["bogus"]}).status_code == 422
    assert client.post(f"/api/decisions/{d['id']}/simulate", json={"exclude_evidence_ids": ["EV-X"]}).status_code == 422
    assert client.post(f"/api/decisions/{d['id']}/simulate", json={"policy_overrides": {"hack": 1}}).status_code == 422


def test_replay_reproduces_decision(client, analyze):
    for key in "ABC":
        d = analyze(scenario(key))
        r = client.get(f"/api/decisions/{d['id']}/replay").json()
        assert r["reproduction"]["reproduced"] is True, r["reproduction"]
        assert r["reproduction"]["model_artifact_match"] is True


def test_outcome_feedback_updates_metrics_and_reliability(client, analyze):
    before = client.get("/api/metrics").json()
    d = analyze(scenario("A"))
    r = client.post(f"/api/decisions/{d['id']}/outcome", json={"actual_label": "suspicious", "notes": "confirmed phishing"})
    assert r.status_code == 200
    o = r.json()["outcome"]
    assert o["decision_correct"] is True and o["error_attribution"]["verdict"] == "correct"
    after = client.get("/api/metrics").json()
    assert after["verified_outcomes"] == before["verified_outcomes"] + 1
    assert after["learned_reliability"]["model"]["alpha"] == before["learned_reliability"]["model"]["alpha"] + 1

    # a wrong automatic decision gets an error attribution
    d2 = analyze(scenario("D"))
    o2 = client.post(f"/api/decisions/{d2['id']}/outcome", json={"actual_label": "suspicious"}).json()["outcome"]
    assert o2["decision_correct"] is False and o2["error_attribution"]["verdict"] == "incorrect"
    assert o2["error_attribution"]["misleading_evidence"]
    assert client.post(f"/api/decisions/{d2['id']}/outcome", json={"actual_label": "maybe"}).status_code == 422


def test_metric_calculation_matches_outcomes(client):
    m = client.get("/api/metrics").json()
    cm = m["model_on_verified"]["confusion_matrix"]
    assert cm["tp"] + cm["fp"] + cm["fn"] + cm["tn"] == m["verified_outcomes"]
    if cm["tp"] + cm["fp"]:
        assert abs(m["model_on_verified"]["precision"] - cm["tp"] / (cm["tp"] + cm["fp"])) < 1e-3
    assert m["offline_test"]["test_metrics"]["overall"]["n"] > 0


def test_conflict_resolution_and_evidence_verification(client, analyze):
    d = analyze(scenario("C"))
    cid = d["conflicts"][0]["id"]
    assert client.post(f"/api/conflicts/{cid}/resolve", json={"resolution": "risk_confirmed", "notes": ""}).status_code == 422
    r = client.post(f"/api/conflicts/{cid}/resolve", json={"resolution": "risk_confirmed", "notes": "Bank confirmed it never asks for OTP"})
    assert r.status_code == 200 and r.json()["status"] == "resolved"
    ev_id = next(e["id"] for e in d["evidence"] if e["category"] == "verified_sender")
    v = client.post(f"/api/evidence/{ev_id}/verify", json={"status": "human_rejected", "notes": "spoofed sender ID"})
    assert v.status_code == 200 and v.json()["verification_status"] == "human_rejected"
    dna = client.get(f"/api/evidence/{ev_id}").json()
    assert dna["original_input"]["text"] == d["input_text"] and dna["decision"]["id"] == d["id"]


def test_review_and_trust_boundary(client, analyze):
    d = analyze(scenario("C"))
    tb = client.get("/api/trust-boundary").json()
    assert any(x["id"] == d["id"] and x["reasons"] for x in tb)
    r = client.post(f"/api/decisions/{d['id']}/review", json={"final_decision": "REJECT", "notes": "OTP request"})
    assert r.json()["review_status"] == "reviewed" and r.json()["human_decision"] == "REJECT"


def test_dashboard_graph_and_model(client, analyze):
    d = analyze(scenario("A"))
    s = client.get("/api/stats").json()
    assert s["total_analyses"] >= 1 and s["recent"]
    g = client.get(f"/api/decisions/{d['id']}/graph").json()
    ids = {n["id"] for n in g["nodes"]}
    assert {"input", "policy", "decision"} <= ids
    assert all(e["source"] in ids and e["target"] in ids for e in g["edges"])
    o = client.get("/api/graph/overview").json()
    assert o["decisions"] and o["categories"]
    m = client.get("/api/model").json()
    assert m["model"]["sha256"] and m["policy"]["version"]


def test_policy_update_versioned(client):
    bad = client.put("/api/policy", json={"changes": {"reject_threshold": 5}})
    assert bad.status_code == 422
    r = client.put("/api/policy", json={"changes": {"reject_threshold": 0.8}, "note": "test"})
    assert r.status_code == 200 and r.json()["config"]["reject_threshold"] == 0.8
    client.put("/api/policy", json={"changes": {"reject_threshold": 0.75}, "note": "restore"})
    assert client.get("/api/audit/verify").json()["valid"] is True


def test_simulation_reports_policy_gate_change(client, analyze):
    d = analyze(scenario("A"))
    drop = [e["id"] for e in d["evidence"] if e["category"] in
            ("suspicious_link", "credential_request", "unverified_sender", "threat_consequence")]
    sim = client.post(f"/api/decisions/{d['id']}/simulate", json={"exclude_evidence_ids": drop, "save": False}).json()
    p4 = next(c for c in sim["policy_changes"] if c["id"] == "P4")
    assert p4["before"].startswith("REJECT") and p4["after"].startswith("ESCALATE")


def test_plain_summary_and_latency(analyze):
    d = analyze(scenario("A"))
    assert "scam" in d["plain_summary"] and d["latency_ms"] > 0
    b = analyze(scenario("B"))
    assert "not have enough information" in b["plain_summary"]


def test_demo_loader_runs_all_scenarios(client):
    r = client.post("/api/demo/load")
    assert r.status_code == 200
    got = {c["scenario"]: c["decision"] for c in r.json()["created"]}
    assert got == {"A": "REJECT", "B": "ESCALATE", "C": "ESCALATE", "D": "APPROVE"}


def test_system_evaluation_exposed(client):
    m = client.get("/api/metrics").json()
    ev = m["system_evaluation"]
    assert ev["overall"]["n"] == 1355
    assert 0 <= ev["overall"]["coverage"] <= 1 and ev["overall"]["false_rejects_legit_blocked"] >= 0
