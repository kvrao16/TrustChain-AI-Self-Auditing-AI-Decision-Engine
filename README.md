# TrustChain AI — Self-Auditing AI Decision Engine

**SpectoV National Hackathon (SNH'26) · Track: Artificial Intelligence · Problem statement SNH-AI-05**

> **Why should we trust this AI decision?**
> TrustChain AI is an AI decision investigation and accountability platform. For every automated decision it records
> the evidence used, where each piece came from, which pieces conflict, what information is missing, how confident
> the system is, which policy rule decided the outcome, and later whether the decision turned out to be correct.

The demonstration domain is **suspicious banking messages** (SMS / email phishing). TrustChain is a
**decision-support prototype**, not a certified fraud-detection system. All demonstration data is synthetic:
the banks are fictional, the domains use the reserved `.example` TLD, and no real credentials appear anywhere.

![Dashboard](docs/screenshots/01-dashboard.png)

---

## What it does (pipeline)

```
Message + sender metadata
   │
   ├─► Evidence extraction  (rules, URL parser, metadata checks)   → Evidence DNA records
   ├─► ML inference         (TF-IDF + Logistic Regression)         → P(suspicious) + exact feature contributions
   ├─► Duplicate detection  (fingerprint + trigram similarity)
   ├─► Conflict detection   (named contradiction pairs, topic clashes, model-vs-rule disagreement)
   ├─► Missing-information checklist                               → completeness
   ├─► Confidence engine    (5 separate quantities, documented formulas)
   ├─► Versioned policy     (6 ordered checks, every one recorded)  → APPROVE / REJECT / ESCALATE
   │                                                                 + Trust Boundary status
   └─► Audit                (replayable JSON trace + SHA-256 hash-chained event log)
            │
            └─► Outcome feedback → error attribution → Beta-posterior reliability → future confidence
```

## How it maps to SNH-AI-05

| Requirement | Where it lives |
|---|---|
| Identify evidence used | `backend/app/engine/evidence.py` → **Evidence DNA** page |
| Track source provenance | Every item stores source, extraction method, exact character span and fingerprint |
| Detect conflicting evidence | `engine/conflicts.py` → **Conflict Center** (radar + human resolution) |
| Estimate confidence | `engine/confidence.py`: model probability, evidence quality, completeness, decision confidence and uncertainty, kept separate |
| Identify missing information | `evidence.assess_missing` → checklist with weights and reasons |
| Machine-readable decision traces | `GET /api/decisions/{id}/trace` (schema `trustchain.decision-trace/v1`) |
| Compare predicted vs actual outcomes | `POST /api/decisions/{id}/outcome` → **Decision Health Monitor** |
| Update future decision confidence | Beta-posterior reliability of the model and of each evidence category, used in future confidence weighting |
| Decision engine | `engine/pipeline.py` + `engine/policy.py` |
| Evidence graph | `GET /api/decisions/{id}/graph` → **Evidence Graph** (React Flow) + 3D core |
| Audit trail | `decisions` table + hash-chained `audit_events` |
| Error attribution | `services.attribute_error` (model vs rule evidence, misleading items, policy note) |

## Distinctive features

1. **Evidence DNA**: ID, original input, source, timestamp, type, extraction method, polarity, verification status, fingerprint, associated decisions.
2. **Decision Sensitivity Lab**: exclude or add evidence, change sender verification or thresholds, and re-run the *real* engine. Removed text spans are masked before the ML model re-scores the text. Results are hypothetical and never modify the stored record.
3. **Evidence Conflict Radar**: supporting, contradicting, unverified, duplicate and missing evidence.
4. **Decision Replay**: re-executes the stored inputs with the stored policy and reliability snapshot, then verifies the decision is reproduced exactly.
5. **Trust Boundary**: *decision available* / *human review required* / *insufficient evidence*, each with reasons.
6. **Decision Health Monitor**: precision, recall, F1, FPR, FNR, confusion matrix, calibration and history, computed only from real labels, plus a system-level evaluation (model alone vs full pipeline).
7. **Plain-language summary**: every decision report starts with an "In simple words" sentence for non-technical users.
8. **One-click demo loader + Start-here guide** for first-time users and judges.

## Honest model results (held-out test set)

| Test subset | n | Precision | Recall | F1 | FPR | ROC-AUC |
|---|---|---|---|---|---|---|
| Real UCI SMS messages | 1,115 | 0.986 | 0.940 | 0.962 | 0.002 | 0.994 |
| Synthetic banking, **unseen templates** | 240 | 0.750 | 1.000 | 0.857 | **0.333** | 0.889 |
| Overall | 1,355 | 0.861 | 0.967 | 0.911 | 0.039 | 0.988 |

The model is strong on real SMS spam. On bank-message wordings it never saw, though, it wrongly flags one in three
legitimate messages. That weakness is exactly why TrustChain never acts on the model alone. Of those 40 wrongly flagged
legitimate messages, the full pipeline auto-rejected **0** and escalated all 40 to a human. That is an internal check,
not an independent benchmark; see [docs/DATASET_AND_MODEL.md](docs/DATASET_AND_MODEL.md).

### Whole-system results (all 1,355 test messages through the full pipeline, no sender metadata)

| | Model alone | TrustChain |
|---|---|---|
| Accuracy on the messages it decides | 96.2% (decides all) | **99.7%** (decides 78%, sends 22% to a human) |
| Model mistakes caught | — | 48 of 51 sent to a human |
| Legitimate messages wrongly blocked | 42 | **0** |
| Scams let through automatically | 9 | 3 |
| Time per message (CPU) | 0.04 ms | 1.6 ms mean |

The gain comes from knowing when **not** to decide, not from a better model. Reproduce with `python ml/evaluate_pipeline.py`.

## New to this? Start here

Open the app and click **Start here** in the sidebar. It explains the problem in plain words and maps each requirement to a page.
You can also read [docs/UNDERSTAND_TRUSTCHAIN.md](docs/UNDERSTAND_TRUSTCHAIN.md). On an empty Overview page, click **Load the 4 demo scenarios**.

## Quick start

Requirements: **Python 3.12**, **Node.js 20+** (tested with Node 24).

```bash
# 1. Backend dependencies
pip install -r backend/requirements.txt

# 2. (Optional) rebuild the dataset and retrain. A trained artifact is already in ml/artifacts/.
python ml/build_dataset.py
python ml/train.py

# 3. Frontend dependencies
cd frontend && npm install && cd ..

# 4. Run (two terminals)
cd backend  && python -m uvicorn app.main:app --port 8000     # API + docs at http://127.0.0.1:8000/docs
cd frontend && npm run dev                                    # UI at http://localhost:5173
```

On Windows you can instead run `powershell -ExecutionPolicy Bypass -File .\start.ps1`.

**Start with an empty system:** stop the backend and delete `backend/trustchain.db`. It is recreated on startup.

## Tests

```bash
cd backend && python -m pytest -q          # 35 unit + API integration tests
cd frontend && npm run e2e                 # 21-step browser test of the full demo flow (needs both servers running and Chrome installed)
```

See [docs/TESTING.md](docs/TESTING.md).

## Project layout

```
backend/app/engine/   classifier · evidence · conflicts · confidence · policy · pipeline · text
backend/app/routes/   analysis · records · insights          (FastAPI routers)
backend/app/          main · models (SQLAlchemy) · schemas (Pydantic) · services · scenarios · config
backend/tests/        test_engine.py · test_api.py
ml/                   build_dataset.py · train.py · data/ · artifacts/ (model.joblib, metrics.json)
frontend/src/pages/   10 pages: Dashboard, Analyzer, EvidenceDNA, EvidenceGraph, ConflictCenter,
                      SensitivityLab, Replay, TrustBoundary, Health, Settings
frontend/e2e/         demo-flow.mjs (Playwright end-to-end test + screenshots)
docs/                 architecture, API, testing, dataset/model, demo script, presentation outline, screenshots
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md): diagrams, data model, confidence formulas, policy
- [API reference](docs/API.md)
- [Dataset & model](docs/DATASET_AND_MODEL.md)
- [Testing](docs/TESTING.md)
- [Five-minute demo script](docs/DEMO_SCRIPT.md)
- [Presentation outline](docs/PRESENTATION_OUTLINE.md)

## Limitations

- Evidence extraction is rule-based pattern detection. It does not "understand" language, and it is not general natural-language contradiction detection.
- Model probabilities are raw logistic-regression outputs. Calibration is *measured* (reliability diagram, Brier score) but not corrected.
- Decision confidence is a documented heuristic score, not a probability.
- Outcome feedback updates reliability estimates. It does **not** retrain model weights.
- The SHA-256 hash chain makes edits to individual audit events *detectable*. It is not cryptographic immutability: anyone with database access could rewrite the whole chain.
- Sender "verified" status is user-supplied metadata. TrustChain records it as *unverified* evidence.
- No authentication: this is a single-user local prototype.

## Data attribution

UCI SMS Spam Collection: T. A. Almeida and J. M. Gómez Hidalgo (2011), UCI Machine Learning Repository,
licensed CC BY 4.0. https://archive.ics.uci.edu/dataset/228/sms+spam+collection
