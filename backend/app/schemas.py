"""Pydantic request schemas (input validation)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from .config import MAX_INPUT_CHARS
from .engine.evidence import CATALOG


class AnalyzeRequest(BaseModel):
    text: str = Field(..., max_length=MAX_INPUT_CHARS, description="Message to analyse")
    sender: str | None = Field(None, max_length=200)
    channel: Literal["sms", "email", "chat", "other"] | None = None
    sender_verified: Literal["verified", "unverified", "unknown"] | None = "unknown"
    scenario: str | None = Field(None, max_length=80)

    @field_validator("text")
    @classmethod
    def not_blank(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 3:
            raise ValueError("Message text must contain at least 3 non-space characters.")
        return v

    def metadata(self) -> dict:
        md = {"sender": (self.sender or "").strip() or None, "channel": self.channel,
              "sender_verified": self.sender_verified if self.sender_verified != "unknown" else None}
        return {k: v for k, v in md.items() if v}


class SimulateRequest(BaseModel):
    exclude_evidence_ids: list[str] = Field(default_factory=list, max_length=100)
    add_evidence_categories: list[str] = Field(default_factory=list, max_length=20)
    sender_verified: Literal["verified", "unverified", "unknown"] | None = None
    policy_overrides: dict = Field(default_factory=dict)
    rescore_model: bool = True
    save: bool = True

    @field_validator("add_evidence_categories")
    @classmethod
    def known_categories(cls, v: list[str]) -> list[str]:
        bad = [c for c in v if c not in CATALOG]
        if bad:
            raise ValueError(f"Unknown evidence categories: {bad}")
        return v


class ReviewRequest(BaseModel):
    final_decision: Literal["APPROVE", "REJECT"]
    notes: str = Field("", max_length=2000)
    reviewer: str = Field("analyst", max_length=80)


class OutcomeRequest(BaseModel):
    actual_label: Literal["suspicious", "legitimate"]
    notes: str = Field("", max_length=2000)
    reviewer: str = Field("analyst", max_length=80)


class VerifyEvidenceRequest(BaseModel):
    status: Literal["human_verified", "human_rejected"]
    notes: str = Field("", max_length=2000)


class ResolveConflictRequest(BaseModel):
    resolution: Literal["risk_confirmed", "legitimacy_confirmed", "false_alarm", "needs_more_information"]
    notes: str = Field(..., min_length=3, max_length=2000)
    resolved_by: str = Field("analyst", max_length=80)


class PolicyUpdateRequest(BaseModel):
    changes: dict
    note: str = Field("", max_length=300)
