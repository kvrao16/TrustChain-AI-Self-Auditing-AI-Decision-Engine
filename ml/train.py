"""
Train the TrustChain AI baseline classifier: TF-IDF + Logistic Regression.

Steps
  1. Load ml/data/dataset.csv (build it first with ml/build_dataset.py).
  2. Split:
       * real UCI rows  -> stratified 80/20 train/test
       * synthetic rows -> whole templates held out (3 suspicious + 3 legitimate)
         so the test set measures generalisation to unseen templates.
  3. Select C with 5-fold stratified CV on the training split only (F1).
  4. Fit on the training split, evaluate once on the held-out test split.
  5. Save model artifact + metrics.json. Every number in metrics.json is computed
     here from held-out data - nothing is hand-written.

Usage:  python ml/train.py
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import calibration_curve
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, brier_score_loss, confusion_matrix, f1_score,
                             precision_score, recall_score, roc_auc_score)
from sklearn.model_selection import StratifiedKFold, cross_val_predict, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "backend"))
from app.engine.text import PREPROCESSING_VERSION, normalize  # noqa: E402

DATA = ROOT / "data" / "dataset.csv"
ART = ROOT / "artifacts"
MODEL_NAME = "TrustChain TF-IDF Logistic Regression"
MODEL_VERSION = "1.1.0"
SEED = 42
HELDOUT_TEMPLATES = {"P02", "P07", "P10", "L01", "L06", "L10"}


def metrics_for(y_true, proba, threshold=0.5) -> dict:
    y_pred = (proba >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    out = {
        "n": int(len(y_true)),
        "positives": int(y_true.sum()),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "false_positive_rate": round(float(fp / (fp + tn)) if (fp + tn) else 0.0, 4),
        "false_negative_rate": round(float(fn / (fn + tp)) if (fn + tp) else 0.0, 4),
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        "brier_score": round(float(brier_score_loss(y_true, proba)), 4),
    }
    if len(set(y_true)) == 2:
        out["roc_auc"] = round(float(roc_auc_score(y_true, proba)), 4)
    return out


def main() -> None:
    df = pd.read_csv(DATA, keep_default_na=False)
    df["clean"] = df["text"].map(normalize)

    real = df[df.origin == "uci_sms_spam"]
    synth = df[df.origin == "synthetic"]
    r_train, r_test = train_test_split(real, test_size=0.2, stratify=real.label, random_state=SEED)
    s_test = synth[synth.template_id.isin(HELDOUT_TEMPLATES)]
    s_train = synth[~synth.template_id.isin(HELDOUT_TEMPLATES)]
    train = pd.concat([r_train, s_train]).sample(frac=1, random_state=SEED)
    test = pd.concat([r_test, s_test])

    def build(c: float) -> Pipeline:
        return Pipeline([
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_df=0.95, sublinear_tf=True,
                                      token_pattern=r"(?u)\b[a-z][a-z]+\b")),
            ("lr", LogisticRegression(C=c, class_weight="balanced", max_iter=2000, random_state=SEED)),
        ])

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
    cv_scores = {}
    for c in (1.0, 4.0, 10.0, 30.0):
        cv_scores[c] = float(np.mean(cross_val_score(build(c), train.clean, train.label, cv=cv, scoring="f1")))
        print(f"  CV  C={c:<5} F1={cv_scores[c]:.4f}")
    best_c = max(cv_scores, key=cv_scores.get)

    t0 = time.perf_counter()
    model = build(best_c).fit(train.clean, train.label)
    fit_seconds = time.perf_counter() - t0

    # Platt calibration fitted on OUT-OF-FOLD log-odds of the training split (never on test data).
    # p_cal = sigmoid(a * log_odds + b). Monotonic, so the exact feature contributions to the
    # log-odds remain a valid explanation.
    t0 = time.perf_counter()
    oof = cross_val_predict(build(best_c), train.clean, train.label, cv=cv, method="decision_function")
    platt = LogisticRegression(C=1e6, max_iter=1000).fit(oof.reshape(-1, 1), train.label)
    cal_a, cal_b = float(platt.coef_[0][0]), float(platt.intercept_[0])
    cal_seconds = time.perf_counter() - t0

    proba = model.predict_proba(test.clean)[:, 1]  # raw probabilities are what the app uses
    platt_proba = 1 / (1 + np.exp(-(cal_a * model.decision_function(test.clean) + cal_b)))
    t0 = time.perf_counter()
    for _ in range(5):
        model.decision_function(test.clean)
    infer_ms = (time.perf_counter() - t0) / 5 / len(test) * 1000
    y = test.label.to_numpy()
    is_real = (test.origin == "uci_sms_spam").to_numpy()

    frac_pos, mean_pred = calibration_curve(y, proba, n_bins=10, strategy="uniform")
    vocab = model.named_steps["tfidf"].get_feature_names_out()
    coefs = model.named_steps["lr"].coef_[0]
    order = np.argsort(coefs)

    ART.mkdir(parents=True, exist_ok=True)
    trained_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    model_path = ART / "model.joblib"
    joblib.dump({"pipeline": model, "name": MODEL_NAME, "version": MODEL_VERSION,
                 "preprocessing": PREPROCESSING_VERSION, "trained_at": trained_at,
                 "threshold": 0.5}, model_path)
    sha = hashlib.sha256(model_path.read_bytes()).hexdigest()

    report = {
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "artifact_sha256": sha,
        "trained_at": trained_at,
        "algorithm": "TF-IDF (word 1-2 grams, sublinear tf) + Logistic Regression (class_weight=balanced)",
        "preprocessing": PREPROCESSING_VERSION,
        "selected_C": best_c,
        "cv_f1_by_C": {str(k): round(v, 4) for k, v in cv_scores.items()},
        "vocabulary_size": int(len(vocab)),
        "probability_calibration": "none - raw logistic-regression probabilities (Platt scaling was tested and NOT adopted, see calibration_experiment)",
        "calibration_experiment": {
            "method": "Platt scaling fitted on 5-fold out-of-fold training log-odds (test set untouched)",
            "parameters": {"a": round(cal_a, 4), "b": round(cal_b, 4)},
            "test_brier_raw": round(float(brier_score_loss(y, proba)), 4),
            "test_brier_platt": round(float(brier_score_loss(y, platt_proba)), 4),
            "adopted": bool(brier_score_loss(y, platt_proba) < brier_score_loss(y, proba)),
        },
        "timing": {"model_fit_seconds": round(fit_seconds, 2), "calibration_seconds": round(cal_seconds, 2),
                   "model_inference_ms_per_message": round(infer_ms, 4),
                   "hardware": "CPU only (no GPU used)"},
        "dataset": {
            "total": int(len(df)),
            "real_uci_sms_spam": int(len(real)),
            "synthetic_banking": int(len(synth)),
            "train_size": int(len(train)),
            "test_size": int(len(test)),
            "heldout_synthetic_templates": sorted(HELDOUT_TEMPLATES),
            "label_meaning": "1 = suspicious (UCI 'spam' or synthetic phishing), 0 = legitimate",
        },
        "test_metrics": {
            "overall": metrics_for(y, proba),
            "real_uci_only": metrics_for(y[is_real], proba[is_real]),
            "synthetic_heldout_templates_only": metrics_for(y[~is_real], proba[~is_real]),
        },
        "calibration_curve": [{"mean_predicted": round(float(m), 4), "fraction_positive": round(float(f), 4)}
                              for m, f in zip(mean_pred, frac_pos)],
        "top_suspicious_features": [{"feature": vocab[i], "weight": round(float(coefs[i]), 3)} for i in order[::-1][:20]],
        "top_legitimate_features": [{"feature": vocab[i], "weight": round(float(coefs[i]), 3)} for i in order[:20]],
    }
    (ART / "metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report["test_metrics"], indent=2))
    print(f"Selected C={best_c}; artifact sha256={sha[:12]}")


if __name__ == "__main__":
    main()
