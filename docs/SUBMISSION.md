# SNH'26 submission: copy-paste text

Fill in the personal fields yourself. Everything below matches the code and the measured results in this repository.

| Form field | What to enter |
|---|---|
| Registration ID | *your SNH-XXXXX ID* |
| Project ID | *your project ID* |
| Full name / Email / Mobile | *yours* |
| PPT link | Upload `docs/submission/TrustChain_AI_SNH26.pptx` (or the PDF) to Google Drive → Share → *Anyone with the link: Viewer* → paste the link |
| GitHub repo link | Your public repo URL (see the push steps at the end) |
| Demo video | Record ≤ 5 min following `docs/DEMO_SCRIPT.md`, upload to YouTube (Unlisted) or Drive, paste the link |

---

## Problem Statement

```
SNH-AI-05 – Self-Auditing AI Decision Engine (AI track).
Automated AI systems make high-impact decisions such as blocking a payment message or flagging fraud, but they rarely explain why, show which evidence they relied on, admit what they don't know, or learn from whether they were actually right. That makes them hard to trust, audit or correct. The challenge is to build a decision engine that justifies each decision with evidence and provenance, detects conflicting signals, reports a confidence level and missing information, produces a machine-readable audit trace, compares predicted versus actual outcomes, attributes errors to their cause, and updates its future confidence from verified outcomes.
```

## Proposed Solution

```
TrustChain AI is a self-auditing decision engine, demonstrated on banking SMS/email scam detection. Each message goes through a transparent pipeline:
(1) Evidence extraction: rules, URL analysis and sender metadata produce "Evidence DNA" records, each with its source, method, exact text span, fingerprint and verification status.
(2) ML model: TF-IDF + Logistic Regression with exact per-word contributions.
(3) Conflict detection: model-vs-rules disagreement, contradictory claims and duplicates.
(4) Separate confidence measures: model probability, evidence quality, completeness, decision confidence.
(5) Versioned policy checks (P1–P6) that APPROVE, REJECT or ESCALATE, abstaining when evidence is insufficient or conflicting.
(6) A SHA-256 hash-chained audit trail plus downloadable JSON traces and exact Decision Replay.
(7) Outcome feedback: analysts record the real outcome; the system attributes any error (model, rule, missing data or policy) and updates Beta-distribution reliability scores that change future confidence, without silently retraining the model.
Extra features: Sensitivity Lab (what-if removal of evidence), Evidence Graph, Conflict Center, Trust Boundary queue, Decision Health monitor, a plain-language summary on every decision, and a Start-here guide.
Measured on 1,355 held-out messages: the model alone is 96.2% accurate. TrustChain automatically decides 78% of messages at 99.7% accuracy, blocks 0 legitimate messages, and escalates 48 of the model's 51 errors to a human. It runs at about 1.6 ms per message on CPU.
```

## Technologies Used

```
Python 3, FastAPI, Pydantic, SQLAlchemy, SQLite, scikit-learn (TF-IDF + Logistic Regression), NumPy, pandas, joblib, pytest; React 19, TypeScript, Vite, Tailwind CSS v4, Motion (formerly Framer Motion), React Flow, Recharts, React Three Fiber (Three.js), Lucide icons, Playwright (end-to-end tests). Dataset: UCI SMS Spam Collection (CC BY 4.0) plus labelled synthetic banking messages. Runs fully offline on CPU; no LLM, no GPU, no paid APIs.
```

---

## Pushing the code to GitHub (you do this; it makes the code public)

1. On github.com → **New repository** → name `trustchain-ai` → Public → do **not** add a README → Create.
2. In the project folder:
   ```bash
   git remote add origin https://github.com/<your-username>/trustchain-ai.git
   git branch -M main
   git push -u origin main
   ```
3. Check that the repository page shows the README and `docs/screenshots`.

## Before you submit, check
- [ ] The PPT has your name and project ID on slide 1 (replace the placeholders).
- [ ] The Drive link opens in a private/incognito window.
- [ ] The video is ≤ 5 minutes and the link is viewable by anyone.
- [ ] The GitHub repo is public.
