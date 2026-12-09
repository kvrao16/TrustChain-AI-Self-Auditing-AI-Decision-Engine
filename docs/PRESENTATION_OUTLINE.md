# SNH'26 presentation outline: TrustChain AI (SNH-AI-05)

Suggested length: 8–10 slides, about 5 minutes plus live demo. Screenshots are in `docs/screenshots/`.

1. **Title**: *TrustChain AI: Self-Auditing AI Decision Engine.* Track: AI · SNH-AI-05 · team names.
   Tagline: *"Why should we trust this AI decision?"*

2. **The problem**: AI decisions in high-impact settings (fraud, credit, moderation) are opaque. When one is wrong,
   nobody can say which evidence misled it, how sure it was, or whether it should have decided at all.

3. **Our answer**: an accountability layer around the model, not another classifier.
   Pipeline graphic: Input → Evidence → AI analysis → Conflicts → Confidence → Policy → Decision → Audit → Outcome feedback.

4. **Requirement coverage**: the 8 SNH-AI-05 requirements and 6 components mapped to features (table from the README).

5. **Six differentiators** (one screenshot each, 2×3 grid): Evidence DNA (`05`), Sensitivity Lab (`08`),
   Conflict Radar (`07`), Decision Replay (`09`), Trust Boundary (`10`), Health Monitor (`11`).

6. **How confidence works**: five separate quantities (model probability, evidence quality, completeness,
   decision confidence, uncertainty), the formula, and the six-check policy. Key rule: *the model alone can never REJECT*.

7. **Honest results**
   - Real UCI SMS test: F1 0.962, FPR 0.2%.
   - Unseen synthetic bank templates: FPR 33%, the model's blind spot.
   - TrustChain on those 40 model mistakes: **0 auto-rejected, 40 escalated** (internal check).
   - Outcome learning: Beta posteriors; no claimed retraining.

8. **Architecture**: React + Vite + TS · FastAPI · scikit-learn · SQLite · hash-chained audit log
   (diagram from `docs/ARCHITECTURE.md`). Testing: 30 pytest tests and a 19-step browser E2E test, all passing.

9. **Limitations & next steps**: rule-based extraction (next: learned extractors, NLI for contradictions);
   no calibration correction (next: Platt/isotonic); add authentication and multi-user review; scheduled
   retraining from verified outcomes with a human approval gate; real-world dataset partnership.

10. **Close**: *"TrustChain doesn't ask you to trust the AI. It shows you why, and knows when not to decide."*
