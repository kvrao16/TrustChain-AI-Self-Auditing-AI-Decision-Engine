"""
Text normalisation shared by training (ml/train.py) and inference.

Keeping a single implementation guarantees the model sees identically
pre-processed text in both places. The replacement tokens are deliberately
human-readable so feature contributions remain explainable
(e.g. the feature "urltoken" means "a URL was present").
"""
from __future__ import annotations

import re

PREPROCESSING_VERSION = "normalize-v1"

URL_RE = re.compile(
    r"(?:https?://|www\.)\S+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|in|io|ly|co|info|xyz|top|example|biz|me)(?:/\S*)?",
    re.IGNORECASE,
)
EMAIL_RE = re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.]+\b")
MONEY_RE = re.compile(r"(?:rs\.?|inr|₹|\$|£|€)\s?\d[\d,]*(?:\.\d+)?", re.IGNORECASE)
PHONE_RE = re.compile(r"\+?\d[\d\s-]{8,}\d")
NUM_RE = re.compile(r"\b\d+\b")
SPACE_RE = re.compile(r"\s+")


def normalize(text: str) -> str:
    """Lower-case and replace volatile entities with stable tokens."""
    t = text.lower()
    t = URL_RE.sub(" urltoken ", t)
    t = EMAIL_RE.sub(" emailtoken ", t)
    t = MONEY_RE.sub(" moneytoken ", t)
    t = PHONE_RE.sub(" phonetoken ", t)
    t = NUM_RE.sub(" numtoken ", t)
    return SPACE_RE.sub(" ", t).strip()
