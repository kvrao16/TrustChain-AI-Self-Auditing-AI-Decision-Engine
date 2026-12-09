# Dataset and model

## Dataset (`ml/build_dataset.py` → `ml/data/dataset.csv`, 6,534 rows)

| Source | Rows | Labels | Notes |
|---|---|---|---|
| **UCI SMS Spam Collection** (real) | 5,574 | 747 spam → *suspicious*, 4,827 ham → *legitimate* | CC BY 4.0. "Spam" is a **proxy** for suspicious messages, not the same as banking phishing. |
| **Synthetic banking messages** | 960 | 480 suspicious, 480 legitimate | 12 phishing + 12 legitimate templates × 40 fills. Fictional banks, `.example` domains, no real credentials. |

Every row has an `origin` column, so real and synthetic data are never confused.

### Why the split matters

Random splitting of template data lets the model memorise templates and produces misleadingly high scores.
Instead:
- **Real rows:** stratified 80/20 train/test split (seed 42).
- **Synthetic rows:** six **whole templates** (P02, P07, P10, L01, L06, L10) are held out for testing only.

Train: 5,179 rows · Test: 1,355 rows.

## Model (`ml/train.py` → `ml/artifacts/model.joblib`)

- Preprocessing (`backend/app/engine/text.py`, shared with inference): lower-casing; URLs, emails, money amounts,
  phone numbers and numbers are replaced by readable tokens (`urltoken`, `moneytoken`, …).
- TF-IDF on word 1–2-grams (min_df 2, max_df 0.95, sublinear tf): 11,785 features.
- Logistic regression with balanced class weights. C was chosen by 5-fold stratified CV (F1) on the training split
  only: C=1 → 0.9726, 4 → 0.9752, 10 → 0.9757, **30 → 0.9762**.
- Explanations: exact linear contributions `tfidf × coefficient` to the log-odds, so SHAP isn't needed for a linear model.
- Calibration: **none applied**. Reliability is measured (calibration curve, Brier score) and displayed.
  *Experiment (v1.1.0):* Platt scaling fitted on out-of-fold log-odds gave test Brier **0.0391** vs **0.0384** raw,
  i.e. slightly worse, so it was **not adopted**. The result is recorded in `metrics.json → calibration_experiment`.
- Training cost (CPU only, no GPU): model fit ≈ 0.4 s; inference ≈ 0.04 ms per message (model only).
  Stored in `metrics.json → timing`.

## Results (held-out test set, computed by `ml/train.py`, stored in `ml/artifacts/metrics.json`)

| Subset | n | Precision | Recall | F1 | FPR | FNR | ROC-AUC | Brier |
|---|---|---|---|---|---|---|---|---|
| Overall | 1,355 | 0.861 | 0.967 | 0.911 | 0.039 | 0.034 | 0.988 | 0.038 |
| Real UCI only | 1,115 | 0.986 | 0.940 | 0.962 | 0.002 | 0.060 | 0.994 | 0.007 |
| Synthetic, unseen templates | 240 | 0.750 | 1.000 | 0.857 | **0.333** | 0.000 | 0.889 | 0.183 |

Overall confusion matrix: TP 260 · FN 9 · FP 42 · TN 1,044.

### Interpretation

- On real SMS the model is accurate and conservative (2 false positives out of 966 legitimate messages).
- On bank-message templates it never saw, it raises **40 false alarms out of 120** legitimate messages.
  Bank alerts share vocabulary with phishing ("account", "OTP", "card"), so a bag-of-words model over-flags them.
- This is the central argument for TrustChain: the model is one witness, not the judge. Rule evidence,
  conflict detection (e.g. *model vs rule disagreement*) and the policy's independence requirement are designed
  to contain this failure mode.
- **Measured containment:** we passed the 40 legitimate held-out messages that the model wrongly flags through the
  full TrustChain pipeline. Result: **0 were auto-rejected; all 40 were escalated to a human**, both with no sender
  metadata and with "verified sender" metadata. (Caveat: the rules and the synthetic templates were written by the
  same team, so this is an internal consistency check, not an independent benchmark.)

## System-level evaluation (whole pipeline, `ml/evaluate_pipeline.py`)

Every one of the 1,355 held-out test messages was run through the full engine (evidence, conflicts, confidence,
policy) with **no sender metadata**, default policy and prior reliabilities. Stored in `ml/artifacts/pipeline_metrics.json`.

| Subset | n | Model alone accuracy | Decided automatically | Accuracy when automatic | Sent to human | Model errors caught | Legit blocked | Scam let through |
|---|---|---|---|---|---|---|---|---|
| Overall | 1,355 | 96.2% | 78.0% (1,057) | **99.7%** | 298 | 48 / 51 | 0 | 3 |
| Real UCI only | 1,115 | 99.0% | 84.0% | 99.7% | 178 | 8 / 11 | 0 | 3 |
| Synthetic, unseen templates | 240 | 83.3% | 50.0% | 100% | 120 | 40 / 40 | 0 | 0 |

Engine latency per message (CPU): mean 1.6 ms, p50 1.5 ms, p95 2.5 ms.

**How to read this honestly.**
- The accuracy gain comes from **abstaining** on hard cases, not from a better model. On the messages it does decide
  automatically, the model alone would have been equally accurate (99.7%).
- The 3 scams let through are UCI spam that reads like casual chat (e.g. *"For sale - arsenal dartboard…"*). No rule fires,
  and the model gives them a low probability.
- **Clean-message path (v1.1.0):** previously the policy required rule evidence before approving, so about 90% of ordinary
  chat messages were escalated (coverage ≈ 10%). The fix was designed before looking at test results. A
  `clean_scan` legitimacy item is added when no risk rule fires. P5 may approve if the model probability is ≤ 0.10, there is no
  organisation claim or link to verify, and completeness is ≥ 0.30. Messages that claim to be from a bank still need
  sender information (Scenario B still abstains).
- Rules and synthetic templates were written by the same team, so the synthetic slice is an internal consistency check.

## Reproduce

```bash
python ml/build_dataset.py   # requires ml/data/raw/SMSSpamCollection (included)
python ml/train.py           # prints CV scores and test metrics, writes artifacts
python ml/evaluate_containment.py   # how the full pipeline handles the model's mistakes
python ml/evaluate_pipeline.py      # full-system accuracy / coverage / latency
```
After retraining, the artifact SHA-256 changes. Replay will then report that older decisions used a different model.
