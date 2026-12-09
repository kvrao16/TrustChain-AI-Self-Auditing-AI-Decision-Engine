# Architecture

## System overview

```mermaid
flowchart LR
  subgraph Browser["Frontend · React + Vite + TypeScript"]
    UI["10 pages<br/>Tailwind · Motion · Recharts<br/>React Flow · React Three Fiber"]
  end
  subgraph API["Backend · FastAPI"]
    R1["routes/analysis<br/>analyze · simulate · replay · trace"]
    R2["routes/records<br/>decisions · evidence · conflicts<br/>review · outcome · trust boundary"]
    R3["routes/insights<br/>stats · metrics · graphs · model · policy · audit"]
    SVC["services.py<br/>persistence · audit chain · learning<br/>error attribution · metrics · graphs"]
    subgraph ENG["engine/ (pure functions, no DB)"]
      E1[evidence.py] --> E2[classifier.py]
      E2 --> E3[confidence.py]
      E3 --> E4[conflicts.py]
      E4 --> E5[policy.py]
      E5 --> E6[pipeline.py]
    end
  end
  DB[("SQLite<br/>decisions · evidence · conflicts<br/>outcomes · simulations<br/>policy_versions · audit_events")]
  ML[["ml/artifacts<br/>model.joblib · metrics.json"]]
  UI -- "/api (Vite proxy)" --> R1 & R2 & R3
  R1 & R2 & R3 --> SVC --> DB
  R1 --> ENG
  ENG --> ML
```

The engine is deliberately **pure**: `pipeline.run(text, metadata, policy, learned_reliability, classifier)`
does no I/O. That one function serves live analysis, Sensitivity Lab simulations and Replay re-execution,
so all three are guaranteed to use identical logic.

## Decision pipeline

```mermaid
flowchart TD
  A[Message + metadata] --> B[Extract evidence<br/>regex rules · URL parser · metadata checks]
  A --> C[ML model<br/>TF-IDF + LogReg → P suspicious]
  B --> D[Mark duplicates<br/>fingerprint / trigram ≥ 0.8]
  C --> D
  D --> E[Reliability per item<br/>status base × learned category factor]
  E --> F[Effective weights<br/>diminishing returns per category]
  F --> G[Rule score = sigmoid Σ weights]
  G --> H[Combined risk<br/>reliability-weighted mix of model + rules]
  G --> I[Conflict detection]
  C --> I
  B --> J[Missing-information checklist]
  H & I & J --> K[Confidence engine]
  K --> L[Policy P1…P6]
  L --> M{Decision + Trust Boundary}
  M --> N[(Trace + audit event)]
```

## Data model

| Table | Purpose |
|---|---|
| `decisions` | One row per analysis: inputs, model version + SHA-256, all confidence components, decision, trust boundary, explanation, policy version, **full JSON trace**, human review |
| `evidence` | Evidence DNA: one row per item, with span, source, method, polarity, weights, reliability, verification status, fingerprint, `duplicate_of` |
| `conflicts` | Detected conflicts: type, severity, rule, evidence IDs, resolution + notes |
| `outcomes` | Verified label per decision, model/decision correctness, error attribution JSON |
| `simulations` | Hypothetical Sensitivity Lab runs (kept separate from decisions) |
| `policy_versions` | Versioned policy configurations; each decision snapshots the one it used |
| `audit_events` | Append-only log; `hash = SHA256(prev_hash, type, decision, payload, timestamp)` |

The `trace` JSON on a decision is the reproducible record. The `evidence.verification_status` column may change
later (human verification); the trace keeps the status *at decision time*.

## Evidence

Each evidence category has a polarity (`risk` or `legitimacy`), a topic (`identity`, `link`, `request`, `tone`)
and a base log-odds weight (see `CATALOG` in `engine/evidence.py`). Examples:

| Category | Polarity | Weight | Detection |
|---|---|---|---|
| credential_request | risk | +2.0 | request verb + secret term in the same sentence, not negated |
| suspicious_link | risk | +0.8 + 0.5 per flag (max 2.5) | URL parser: shortener, raw IP, http://, look-alike brand, security words, risky TLD |
| security_disclaimer | legitimacy | −1.2 | secret term in a negated context ("never share your OTP") |
| official_domain_link | legitimacy | −1.5 | host matches trusted-domain list |
| verified_sender | legitimacy | −1.5 | user-supplied metadata (recorded as *unverified*) |

## Confidence engine (five separate quantities)

| Quantity | Formula |
|---|---|
| **Model probability** | `sigmoid(intercept + Σ tfidf_i × coef_i)`, raw logistic output |
| **Evidence quality** | mean reliability of counted rule evidence; reliability = status base (machine_checked 0.85, unverified 0.60, human_verified 1.0, human_rejected 0) × learned category factor |
| **Completeness** | weighted share of applicable checklist items present (sender identity 0.25, verification 0.25, channel 0.10, textual indicators 0.30, link destination 0.20*, organisation claim 0.15*; *only when applicable) |
| **Decision confidence** | `clamp(0.35·decisiveness + 0.20·agreement + 0.25·quality + 0.20·completeness − conflict_penalty, 0, 1)` |
| **Uncertainty** | `1 − decision confidence`, also reported with the model's entropy in bits |

where
- `rule_score = sigmoid(Σ effective_weight)`, and `effective_weight = weight × count_multiplier × reliability`. The multiplier is 1 for the strongest item in a category, 0.5 for further distinct items, and 0 for duplicates or rejected items.
- `combined_risk = (w_m·P_model + w_r·rule_score)/(w_m + w_r)`, where `w_m = 0.5 × learned model reliability` and `w_r = 0.5 × mean evidence reliability`.
- `decisiveness = |combined_risk − 0.5| × 2` and `agreement = 1 − |P_model − rule_score|`.
- `conflict_penalty` = high 0.25, medium 0.12 or low 0.05 per open conflict, capped at 0.6.

## Policy and Trust Boundary

Every check is evaluated and stored. The first triggered check decides.

| Check | Triggers when | Result |
|---|---|---|
| P1 Sufficient evidence | no independent evidence, or completeness < 0.40 with indecisive risk | ESCALATE · INSUFFICIENT_EVIDENCE |
| P2 No high-severity conflict | an open high-severity conflict exists | ESCALATE · HUMAN_REVIEW_REQUIRED |
| P3 Model and rules agree | they point in opposite directions with a gap ≥ 0.40 | ESCALATE · HUMAN_REVIEW_REQUIRED |
| P4 High-risk gate | combined risk ≥ 0.75 | REJECT if ≥ 2 **distinct** risk categories and confidence ≥ 0.55; otherwise ESCALATE |
| P5 Low-risk gate | combined risk ≤ 0.30 | APPROVE if confidence ≥ 0.55 and either completeness ≥ 0.60 **or** the clean-message path holds (no risk evidence, no organisation claim or link to verify, model p ≤ 0.10, completeness ≥ 0.30); otherwise ESCALATE |
| P6 Uncertain band | otherwise | ESCALATE · HUMAN_REVIEW_REQUIRED |

P4 means **an unverified model prediction can never be the sole basis for a REJECT**.

## Learning from outcomes

Verified outcomes update Beta-Bernoulli posteriors (`services.learned_reliability`):
- **Model:** prior Beta(8, 2). Each outcome adds a success if the model's direction matched the label, otherwise a failure.
- **Evidence category:** prior Beta(4, 1). Each counted item that pointed toward the verified label is a success.

The posterior means feed the next decision's reliability and combination weights. The values used are
snapshotted into each trace, so Replay stays exactly reproducible. Model weights are **never** retrained here.

**Error attribution** (`services.attribute_error`) records, for each outcome: whether the model, the rule evidence
and the final decision were correct; each component's share of the error; the misleading evidence items; and the
policy check that allowed the action.

## Additions in v1.1.0

- **`clean_scan` evidence**: when no risk rule matches anywhere in the text, one legitimacy item records *"no risk pattern matched"*, so P1 sees a real, auditable negative check instead of an empty evidence list.
- **Plain-language summary** (`trace.plain_summary`) and **engine latency** (`trace.latency_ms`) are stored with every decision.
- **`POST /api/demo/load`** runs the four demonstration scenarios through the real engine.
- **System evaluation** (`ml/evaluate_pipeline.py` → `pipeline_metrics.json`) is exposed via `GET /api/metrics → system_evaluation`.
