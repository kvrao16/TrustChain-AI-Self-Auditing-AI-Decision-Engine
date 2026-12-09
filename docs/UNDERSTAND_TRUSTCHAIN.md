# Understand TrustChain in 10 minutes

A plain-language guide for the person presenting this project. Read it once before the demo.

---

## 1. What the problem statement actually asks

SNH-AI-05, the "Self-Auditing AI Decision Engine", asks for this:

> Build an AI that makes a decision **and can also explain and check itself**.

A normal AI says "this is fraud" and stops there. The problem asks for an AI that can also answer these questions:

| Question a judge might ask | Word used in the problem statement |
|---|---|
| What clues did you use? | **evidence** |
| Where did each clue come from? | **provenance** |
| Did any clues disagree? | **conflicting signals** |
| How sure are you? | **confidence** |
| What didn't you know? | **missing information** |
| Can I see the full record? | **machine-readable trace / audit trail** |
| Were you actually right, later? | **predicted vs actual outcome** |
| Do you get better after mistakes? | **updating future confidence** |
| Which part caused the mistake? | **error attribution** |

## 2. What TrustChain does, in one example

You paste this SMS: *"URGENT: your account will be blocked. Verify now at http://secure-bank-login.example"*

1. **It finds clues (evidence):** "URGENT" (urgency), "will be blocked" (threat), a strange link (suspicious URL), and no known sender.
2. **The ML model gives its opinion:** 0.97, meaning the words look like scams it saw during training.
3. **It checks for disagreements (conflicts):** do the model and the rules disagree? Does a "verified sender" ask for an OTP?
4. **It calculates confidence:** how strong the clues are, how complete the information is, and how much they agree.
5. **It applies rules (policy P1–P6):** for example, *"never REJECT unless there are at least 2 different kinds of risk clue"*.
6. **It decides:** **REJECT**, **APPROVE** or **ESCALATE** (ask a human). It escalates when it is unsure; it does not guess.
7. **It saves everything** in a hash-chained audit log you can download as JSON.
8. **Later, you tell it the truth** (Decision Replay → record outcome). It says whether it was right and which part was to blame, then adjusts how much it trusts that kind of clue next time.

## 3. What each page is for

| Sidebar page | In one line |
|---|---|
| **Start here** | This guide, inside the app. |
| Overview | Totals, charts and a 3D view of all decisions. Has the *Load the 4 demo scenarios* button. |
| Message Analyzer | Paste a message and get a decision with a full report. Read the **In simple words** box first. |
| Evidence DNA | A table of every clue with its source, method and fingerprint. |
| Evidence Graph | The same clues drawn as a picture: message → clues → conflicts → rules → decision. |
| Conflict Center | Clues that disagree; a human can resolve them with a note. |
| Sensitivity Lab | "What if?": remove a clue and see whether the decision changes. Nothing real is changed. |
| Decision Replay | Re-runs an old decision to prove it gives the same answer, and records the real outcome. |
| Trust Boundary | Lists every case the AI refused to decide alone, with the reason. |
| Decision Health | Accuracy numbers: live (from outcomes you record) and offline (from the test set). |
| Model & Settings | Model details, policy thresholds, and the audit-chain check. |

## 4. The 4 demo scenarios (memorise these)

| | Message type | Result | Why |
|---|---|---|---|
| **A** | Phishing: urgent + fake link + asks for password | **REJECT** | Many independent risk clues |
| **B** | Bank statement reminder, no sender info | **ESCALATE: insufficient evidence** | It claims to be a bank but nothing can be verified |
| **C** | Verified sender, official link, **asks for OTP** | **ESCALATE: human review** | Clues contradict each other |
| **D** | Normal debit alert from verified sender | **APPROVE** | Enough clean evidence |

## 5. The accuracy story (what to say honestly)

- **ML model alone:** 96.2% accurate on 1,355 test messages. But on bank messages it had never seen, it wrongly flagged **1 in 3 genuine messages** as scams.
- **Whole TrustChain system:** decides **78%** of messages by itself, at **99.7%** accuracy, and sends the other 22% to a human.
  It blocked **0 genuine messages** and caught **48 of the model's 51 mistakes**.
- **Be honest about why:** the improvement comes from *knowing when not to decide*, not from a smarter model.
  3 spam messages still got through because they read like ordinary chat.
- **Speed:** about 1.6 milliseconds per message, on a normal laptop CPU. No GPU, no ChatGPT or other LLM, no internet needed.

## 6. What is new in this version (v1.1.0)

1. **"In simple words" summary** at the top of every decision report.
2. **Start here** page explaining the problem inside the app.
3. **One-click demo loader**, so judges see data immediately.
4. **Higher automatic coverage:** before, the system sent about 90% of normal chat messages to a human. Now it recognises clean messages, with no risk clue, no bank claim and a low model score, and approves them. Coverage went from about 10% to 78% while staying 99.7% accurate.
5. **System-level accuracy panel** on Decision Health: model alone vs full system.
6. **Calibration experiment:** we tried Platt scaling; it made results slightly worse (Brier 0.0391 vs 0.0384), so we did not use it and we say so.
7. **Latency measured** per decision and shown in the report.

## 7. How to run it

You need Python 3.10+ and Node.js 18+ installed.

**Easiest (Windows):** in the project folder, right-click → *Open in Terminal*, then run:
```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```
Then open **http://localhost:5173**.

**Manual (two terminals):**
```bash
# terminal 1
cd backend
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000

# terminal 2
cd frontend
npm install
npm run dev
```
Open http://localhost:5173 → click **Start here** → click **Load the 4 demo scenarios**.

**Start fresh:** stop the backend, delete `backend/trustchain.db`, and start it again.

**Run the tests:** `cd backend && python -m pytest -q` (35 tests). With both servers running: `cd frontend && npm run e2e` (21 browser checks).

## 8. Likely judge questions, short answers

- **Is it ChatGPT / an LLM?** No. It uses a small ML model (TF-IDF + Logistic Regression) plus transparent rules, so every number can be explained exactly.
- **Why not deep learning?** Explainability was the goal. For a linear model the explanation is exact, not an approximation.
- **Does it retrain itself from feedback?** No, on purpose. Feedback updates trust scores (Beta distributions) that change future confidence. Retraining is a separate, deliberate step.
- **Is the audit log tamper-proof?** It is tamper-*evident*: each record stores the hash of the previous one, so any edit is detected. It is not a blockchain.
- **What data?** The public UCI SMS Spam Collection (5,574 real SMS) plus synthetic bank messages for fictional banks, clearly labelled.
- **Biggest weakness?** The model over-flags unfamiliar genuine bank messages, and 3 chat-like spam messages slipped through. Both are measured and shown in the app.
