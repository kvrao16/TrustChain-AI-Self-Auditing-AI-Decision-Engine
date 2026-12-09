# Five-minute demonstration script

**Before you present**
1. Stop the backend, delete `backend/trustchain.db` (to start clean), and start both servers (`start.ps1`).
2. Open http://localhost:5173 at a 1440 px+ window width. Close other tabs.
3. Rehearse once. Every number shown on screen is computed live, so it may differ slightly from these notes.

---

### 0:00–0:30 · The problem (Overview page, empty)
> "AI systems make decisions, but rarely tell us *why we should trust them*. SNH-AI-05 asks for an engine that
> audits itself. TrustChain records the evidence, provenance, conflicts, confidence and policy behind every
> decision, and learns from what actually happened."

Point at the empty state: *"Nothing here is pre-filled. Every number comes from stored decisions."*
Optionally click **Start here** in the sidebar: *"This page maps each requirement in the problem statement to the page that answers it."*

### 0:30–1:30 · Scenario A: credential phishing (Message Analyzer)
1. Click **Message Analyzer** → scenario **A** → **Run analysis**.
2. Point at **REJECT · Decision available**.
3. Point at the meters: *"Model probability and decision confidence are separate numbers. The model is one witness, not the judge."*
4. Hover the highlighted spans in the message: *"Every highlight is an evidence item tied to its exact characters."*
5. Point at **Why the model scored it this way**: *"Exact feature contributions. For logistic regression these are exact, not approximations."*
6. Point at **Policy evaluation**: *"P4, the high-risk gate, decided. It needs two independent kinds of evidence, so the model alone can never reject."*

### 1:30–2:00 · Evidence DNA + Graph
1. Click **Evidence DNA** (button in the report). Click the *Suspicious link* row.
   *"Source, extraction method, URL flags, fingerprint, and a link back to the original input."*
2. Click **Evidence Graph**. Click the decision node: *"input → sources → evidence → policy → decision."*

### 2:00–2:45 · Sensitivity Lab (the differentiator)
1. **Sensitivity Lab** → pick the Scenario A decision.
2. Exclude *Suspicious link*, *Credential request* and *Sender not verified* → **Run simulation**.
   *"The decision **holds**: threat language plus urgency are still two independent signals. It doesn't hinge on one item."*
3. Also exclude the three *Threat of account action* rows → **Run simulation**.
   *"Now it flips to ESCALATE. The model re-scored the masked text and P4's gate no longer passes. This is hypothetical: the audit record still says REJECT."*

### 2:45–3:30 · Scenarios B and C: the Trust Boundary
1. Analyzer → **B** → Run: *"Plausible notice, no sender information. The system **abstains**: insufficient evidence."*
   Point at the **In simple words** box: *"Every report starts with one sentence a non-expert can read."*
2. Analyzer → **C** → Run: *"A verified sender and an official link, yet it asks for an OTP. The model says 0.99 suspicious and the rules say 0.18. Four conflicts. Human review required."*
3. **Conflict Center**: show the radar columns. Type a note and click **Resolve** on the first conflict.
4. **Trust Boundary**: *"Every abstention, with the exact policy reason."*

### 3:30–4:15 · Replay + outcome feedback (learning)
1. **Decision Replay** → choose Scenario A. *"Decision reproduced exactly: same model hash, policy snapshot and reliability snapshot."*
2. Scroll to **Record the verified outcome** → *Actually suspicious* → **Record**.
   Point at **Error attribution** and the **model reliability before → after** numbers:
   *"Outcomes update Beta-posterior reliability, which changes future confidence. We don't pretend to retrain the model."*
3. Scroll to the **Event timeline**: *"Every event is in a SHA-256 hash chain. It's tamper-evident; we don't claim it's tamper-proof."*

### 4:15–5:00 · Honesty + close (Decision Health)
1. **Decision Health**: live metrics from verified outcomes only.
2. Scroll to **Offline evaluation**: *"F1 0.96 on real SMS. But on bank templates it never saw, the model wrongly flags a third of legitimate messages."*
   *"We measured what TrustChain does with those 40 mistakes: zero were auto-rejected, and all 40 went to a human. That's why the trust layer exists."*
3. Point at **System-level accuracy** (top of the page): *"Across all 1,355 test messages, the model alone is 96.2% accurate. TrustChain decides 78% automatically at 99.7% accuracy, blocks zero legitimate messages, and sends the rest to a human. The gain comes from knowing when not to decide."*
4. Return to **Overview**: drag the 3D core. *"Each node is a real decision or evidence category."*

> "TrustChain doesn't ask you to trust the AI. It shows you the evidence, the doubts and the rules, and it knows when not to decide."

---

### Backup answers for judges
- **Is the confidence a probability?** No. It's a documented heuristic (formula in `docs/ARCHITECTURE.md`). Model probability is a separate value, and its calibration is shown in Decision Health.
- **Does feedback retrain the model?** No. It updates reliability estimates used in confidence weighting. Retraining is a deliberate offline step (`ml/train.py`).
- **How is contradiction detected?** With transparent rules: named contradiction pairs, same-topic polarity clashes and model-vs-rule gaps. It is not general NLI.
- **Why is accuracy higher than the model's?** Because it abstains on the hardest 22%. We say so on screen: on the cases it decides, the model alone would be equally accurate. The value is that wrong decisions become human reviews.
- **Latency / hardware?** CPU only, about 1.6 ms per message for the whole engine. No GPU and no LLM, so 0 tokens.
- **Real data?** UCI SMS Spam Collection (5,574 real messages) plus clearly labelled synthetic banking templates, with whole templates held out for testing.
