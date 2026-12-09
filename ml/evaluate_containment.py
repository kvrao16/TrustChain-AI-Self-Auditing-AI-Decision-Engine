"""
How does the full TrustChain pipeline handle messages the ML model gets WRONG?

Takes every held-out synthetic message (templates never seen in training), keeps the
ones the model misclassifies, and runs them through the complete decision pipeline.
Reports how many were auto-rejected / auto-approved vs. escalated to a human.

Caveat: the rules and the synthetic templates were written by the same team, so this
is an internal consistency check, not an independent benchmark.

Usage:  python ml/evaluate_containment.py
"""
from __future__ import annotations

import csv
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "backend"))
from app.config import MODEL_PATH  # noqa: E402
from app.engine.classifier import Classifier  # noqa: E402
from app.engine.pipeline import run  # noqa: E402
from app.engine.policy import DEFAULT_POLICY  # noqa: E402

sys.path.insert(0, str(ROOT))
from train import HELDOUT_TEMPLATES  # noqa: E402

clf = Classifier(MODEL_PATH)
rows = [r for r in csv.DictReader((ROOT / "data" / "dataset.csv").open(encoding="utf-8"))
        if r["template_id"] in HELDOUT_TEMPLATES]
wrong = [r for r in rows if (clf.predict(r["text"]).probability >= 0.5) != (r["label"] == "1")]
print(f"Held-out synthetic messages: {len(rows)}; model misclassified: {len(wrong)}")

for label, md in (("no metadata", {}), ("sender_verified=verified", {"sender": "BANK-ID", "channel": "sms", "sender_verified": "verified"})):
    outcome = Counter()
    for r in wrong:
        decision = run(r["text"], md, DEFAULT_POLICY, {}, clf)["decision"]
        truth_suspicious = r["label"] == "1"
        if decision == "ESCALATE":
            outcome["escalated to human"] += 1
        elif (decision == "REJECT") == truth_suspicious:
            outcome["auto-decided correctly"] += 1
        else:
            outcome["auto-decided WRONGLY"] += 1
    print(f"  [{label}] {dict(outcome)}")
