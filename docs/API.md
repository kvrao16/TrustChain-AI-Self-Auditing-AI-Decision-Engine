# API reference

Base URL: `http://127.0.0.1:8000`. Interactive OpenAPI docs: **`/docs`**.
All bodies are JSON. Validation errors return `422 {"detail": "Invalid input", "errors": [{"field", "message"}]}`.
Unexpected errors return `500 {"detail": "Internal server error"}`; details are kept in server logs only.

## Analysis

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Liveness + model loaded |
| GET | `/api/scenarios` | Demonstration scenarios A–D (synthetic) |
| GET | `/api/evidence-catalog` | Evidence categories with polarity, topic, weight |
| POST | `/api/analyze` | Run the full pipeline and store the decision |
| POST | `/api/decisions/{id}/simulate` | Hypothetical Sensitivity Lab run (record unchanged) |
| GET | `/api/decisions/{id}/replay` | Stored trace + re-execution reproducibility check |
| GET | `/api/decisions/{id}/trace` | Machine-readable JSON audit export (download) |

`POST /api/analyze`
```json
{ "text": "URGENT: verify your password at http://...", "sender": "+44 7700 900123",
  "channel": "sms", "sender_verified": "unverified", "scenario": "optional label" }
```
`text` must have 3–5000 non-space characters. `channel` is one of `sms | email | chat | other`.
`sender_verified` is one of `verified | unverified | unknown`. Returns the full decision detail, including `trace`.

`POST /api/decisions/{id}/simulate`
```json
{ "exclude_evidence_ids": ["EV-…"], "add_evidence_categories": ["verified_sender"],
  "sender_verified": "verified", "policy_overrides": {"reject_threshold": 0.8},
  "rescore_model": true, "save": true }
```
Returns `original`, `simulated`, `delta`, `decision_changed`, `policy_changes`, `why` and `hypothetical: true`.

## Records

| Method | Path | Description |
|---|---|---|
| GET | `/api/decisions?limit=&decision=&boundary=` | Decision summaries |
| GET | `/api/decisions/{id}` | Full detail: trace, evidence, conflicts, outcome, simulations |
| GET | `/api/decisions/{id}/graph` | Evidence-graph nodes/edges |
| POST | `/api/decisions/{id}/review` | `{final_decision: APPROVE\|REJECT, notes, reviewer}` |
| POST | `/api/decisions/{id}/outcome` | `{actual_label: suspicious\|legitimate, notes, reviewer}` → error attribution + reliability update |
| GET | `/api/evidence?category=&polarity=&status=&source=&q=` | Evidence DNA records |
| GET | `/api/evidence/{id}` | DNA detail + original input, decision, conflicts, same-fingerprint decisions |
| POST | `/api/evidence/{id}/verify` | `{status: human_verified\|human_rejected, notes}` |
| GET | `/api/conflicts?status=open\|resolved` | Conflicts with their evidence |
| POST | `/api/conflicts/{id}/resolve` | `{resolution, notes (required), resolved_by}` |
| GET | `/api/trust-boundary` | Decisions behind the trust boundary, with reasons |

## Insights

| Method | Path | Description |
|---|---|---|
| GET | `/api/stats` | Dashboard statistics |
| GET | `/api/metrics` | Live verified-outcome metrics, calibration, history, learned reliability, offline test metrics |
| GET | `/api/graph/overview` | Data for the 3D decision core |
| GET | `/api/model` | Model identity, offline evaluation, active policy, system config |
| PUT | `/api/policy` | `{changes: {...}, note}` → creates a new active policy version |
| GET | `/api/audit/events?decision_id=` | Hash-chained audit events |
| GET | `/api/audit/verify` | Recomputes the hash chain |

## Trace schema (`trustchain.decision-trace/v1`)

```
decision_id, generated_at,
input:            { text, metadata }
model:            { name, version, sha256, preprocessing, probability, log_odds, intercept, top_contributions[] }
evidence[]:       { id, category, label, polarity, topic, weight, effective_weight, reliability, text_span,
                    span_start, span_end, source, source_detail, extraction_method, explanation,
                    verification_status, fingerprint, duplicate_of, extracted_at }
conflicts[]:      { id, type, severity, rule, evidence_ids, explanation, status }
information_checks[]: { key, label, weight, present, why }
radar:            { direction, supporting[], contradicting[], duplicate[], unverified[], missing[] }
confidence:       { model_probability, rule_score, combined_risk, evidence_quality, completeness,
                    decisiveness, agreement, conflict_penalty, decision_confidence, uncertainty, … }
policy:           { version, config, result: { decision, trust_boundary, decisive_check, checks[] } }
learned_reliability_snapshot, decision, trust_boundary, risk_level, explanation
```
