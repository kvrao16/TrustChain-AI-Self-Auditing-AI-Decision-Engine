"""
Loads the trained TF-IDF + Logistic Regression artifact and runs inference.

Explainability: logistic regression is linear in log-odds, so
    log_odds = intercept + sum_i(tfidf_i * coef_i)
Each term tfidf_i * coef_i is the *exact* contribution of feature i to the
prediction (no approximation, so SHAP is unnecessary for this model).
"""
from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass, field
from pathlib import Path

import joblib
import numpy as np

from .text import normalize


@dataclass
class ModelOutput:
    probability: float           # P(suspicious) from the model - raw, not separately calibrated
    label: str                   # "suspicious" | "legitimate" at threshold
    log_odds: float
    intercept: float
    contributions: list[dict] = field(default_factory=list)
    normalized_text: str = ""


class Classifier:
    def __init__(self, path: Path):
        if not path.exists():
            raise FileNotFoundError(f"Model artifact not found at {path}. Run: python ml/train.py")
        bundle = joblib.load(path)
        self.pipeline = bundle["pipeline"]
        self.name: str = bundle["name"]
        self.version: str = bundle["version"]
        self.preprocessing: str = bundle["preprocessing"]
        self.trained_at: str = bundle["trained_at"]
        self.threshold: float = bundle.get("threshold", 0.5)
        self.sha256 = hashlib.sha256(path.read_bytes()).hexdigest()
        self._vec = self.pipeline.named_steps["tfidf"]
        self._lr = self.pipeline.named_steps["lr"]
        self._vocab = self._vec.get_feature_names_out()
        self._coef = self._lr.coef_[0]

    def predict(self, text: str, top_k: int = 10) -> ModelOutput:
        clean = normalize(text)
        x = self._vec.transform([clean])
        intercept = float(self._lr.intercept_[0])
        idx = x.indices
        contrib = x.data * self._coef[idx]
        log_odds = intercept + float(contrib.sum())
        prob = 1.0 / (1.0 + math.exp(-log_odds))
        order = np.argsort(-np.abs(contrib))[:top_k]
        contributions = [
            {"feature": str(self._vocab[idx[i]]), "tfidf": round(float(x.data[i]), 4),
             "coefficient": round(float(self._coef[idx[i]]), 4),
             "contribution": round(float(contrib[i]), 4),
             "direction": "suspicious" if contrib[i] > 0 else "legitimate"}
            for i in order
        ]
        return ModelOutput(
            probability=round(prob, 6),
            label="suspicious" if prob >= self.threshold else "legitimate",
            log_odds=round(log_odds, 4),
            intercept=round(intercept, 4),
            contributions=contributions,
            normalized_text=clean,
        )

    def info(self) -> dict:
        return {"name": self.name, "version": self.version, "sha256": self.sha256,
                "preprocessing": self.preprocessing, "trained_at": self.trained_at,
                "threshold": self.threshold, "vocabulary_size": int(len(self._vocab))}
