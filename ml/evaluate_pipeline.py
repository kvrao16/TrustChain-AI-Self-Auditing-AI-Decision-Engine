"""
System-level evaluation: run the COMPLETE TrustChain pipeline (evidence, model, conflicts,
confidence, policy) on every held-out test message and measure:

  * coverage            - share of messages decided automatically (APPROVE / REJECT)
  * automated accuracy  - accuracy on those automatic decisions only
  * wrong auto-actions  - false REJECTs (legit blocked) and false APPROVEs (fraud let through)
  * escalation reasons  - which policy check sent each case to a human
  * latency             - end-to-end pipeline time per message (CPU)

compared with the ML model acting alone on the same messages.

Test messages carry no sender metadata (the UCI data has none), so this is a conservative
setting: missing sender information pushes many cases to human review.

Usage:  python ml/evaluate_pipeline.py      -> ml/artifacts/pipeline_metrics.json
"""
from __future__ import annotations

import json
import statistics
import sys
import time
from collections import Counter
from pathlib import Path

import pandas as pd
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "backend"))
sys.path.insert(0, str(ROOT))
from app.config import MODEL_PATH  # noqa: E402
from app.engine.classifier import Classifier  # noqa: E402
from app.engine.pipeline import run  # noqa: E402
from app.engine.policy import DEFAULT_POLICY  # noqa: E402
from train import HELDOUT_TEMPLATES, SEED  # noqa: E402


def summarise(rows: list[dict]) -> dict:
    n = len(rows)
    auto = [r for r in rows if r["decision"] != "ESCALATE"]
    correct_auto = sum(1 for r in auto if (r["decision"] == "REJECT") == r["truth"])
    false_reject = sum(1 for r in auto if r["decision"] == "REJECT" and not r["truth"])
    false_approve = sum(1 for r in auto if r["decision"] == "APPROVE" and r["truth"])
    model_correct = sum(1 for r in rows if r["model_says_suspicious"] == r["truth"])
    model_on_auto = sum(1 for r in auto if r["model_says_suspicious"] == r["truth"])
    return {
        "n": n,
        "model_alone_accuracy": round(model_correct / n, 4) if n else None,
        "model_alone_errors": n - model_correct,
        "coverage": round(len(auto) / n, 4) if n else None,
        "automatic_decisions": len(auto),
        "escalated_to_human": n - len(auto),
        "automated_accuracy": round(correct_auto / len(auto), 4) if auto else None,
        "model_accuracy_on_same_auto_cases": round(model_on_auto / len(auto), 4) if auto else None,
        "wrong_automatic_decisions": len(auto) - correct_auto,
        "false_rejects_legit_blocked": false_reject,
        "false_approves_fraud_let_through": false_approve,
        "decisions": dict(Counter(r["decision"] for r in rows)),
        "escalation_reasons": dict(Counter(r["decisive"] for r in rows if r["decision"] == "ESCALATE")),
        "model_errors_caught_by_escalation": sum(1 for r in rows if r["model_says_suspicious"] != r["truth"]
                                                 and r["decision"] == "ESCALATE"),
    }


def main() -> None:
    df = pd.read_csv(ROOT / "data" / "dataset.csv", keep_default_na=False)
    real = df[df.origin == "uci_sms_spam"]
    synth = df[df.origin == "synthetic"]
    _, r_test = train_test_split(real, test_size=0.2, stratify=real.label, random_state=SEED)
    test = pd.concat([r_test, synth[synth.template_id.isin(HELDOUT_TEMPLATES)]])

    clf = Classifier(MODEL_PATH)
    rows, latencies = [], []
    for _, r in test.iterrows():
        t0 = time.perf_counter()
        trace = run(r.text, {}, DEFAULT_POLICY, {}, clf)
        latencies.append((time.perf_counter() - t0) * 1000)
        rows.append({"origin": r.origin, "truth": r.label == 1, "decision": trace["decision"],
                     "decisive": trace["policy"]["result"]["decisive_check"],
                     "model_says_suspicious": trace["model"]["probability"] >= 0.5})

    latencies.sort()
    report = {
        "description": "Full TrustChain pipeline on the held-out test set, no sender metadata, default policy, prior reliabilities.",
        "model_version": clf.version,
        "model_sha256": clf.sha256,
        "overall": summarise(rows),
        "real_uci_only": summarise([r for r in rows if r["origin"] == "uci_sms_spam"]),
        "synthetic_heldout_only": summarise([r for r in rows if r["origin"] == "synthetic"]),
        "latency_ms": {"mean": round(statistics.mean(latencies), 2), "p50": round(latencies[len(latencies) // 2], 2),
                       "p95": round(latencies[int(len(latencies) * 0.95)], 2), "max": round(latencies[-1], 2),
                       "note": "pipeline only (no HTTP/database), single CPU thread"},
    }
    (ROOT / "artifacts" / "pipeline_metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
