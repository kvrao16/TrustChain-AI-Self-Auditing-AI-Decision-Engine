// Typed client for the TrustChain FastAPI backend. All data shown in the UI comes from here.

export type DecisionKind = "APPROVE" | "REJECT" | "ESCALATE";
export type Boundary = "DECISION_AVAILABLE" | "HUMAN_REVIEW_REQUIRED" | "INSUFFICIENT_EVIDENCE";

export interface EvidenceItem {
  id: string;
  decision_id?: string;
  category: string;
  label: string;
  polarity: "risk" | "legitimacy";
  topic: string;
  weight: number;
  effective_weight: number;
  reliability: number;
  text_span: string;
  span_start: number | null;
  span_end: number | null;
  source: string;
  source_detail: string;
  extraction_method: string;
  explanation: string;
  verification_status: string;
  verification_notes?: string | null;
  fingerprint: string;
  duplicate_of: string | null;
  duplicate_reason?: string;
  url_flags?: string[];
  created_at?: string;
}

export interface ConflictItem {
  id: string;
  decision_id?: string;
  type: string;
  severity: "high" | "medium" | "low";
  rule: string;
  evidence_ids: string[];
  explanation: string;
  status: string;
  resolution?: string | null;
  resolution_notes?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
}

export interface InfoCheck { key: string; label: string; weight: number; present: boolean; why: string }
export interface PolicyCheck {
  id: string; name: string; triggered: boolean; detail: string;
  decision: string | null; boundary: string | null; decisive?: boolean;
}

export interface Confidence {
  model_probability: number; rule_score: number; combined_risk: number; evidence_quality: number;
  completeness: number; decisiveness: number; agreement: number; conflict_penalty: number;
  decision_confidence: number; uncertainty: number; model_entropy_bits: number; counted_evidence: number;
  calibration_note: string; formula: string; rule_logit: number;
  combination: { combined_risk: number; model_weight_effective: number; rule_weight_effective: number;
    model_reliability: number; rule_reliability: number; formula: string };
}

export interface Contribution { feature: string; tfidf: number; coefficient: number; contribution: number; direction: string }

export interface Trace {
  schema: string;
  decision_id: string;
  generated_at: string;
  input: { text: string; metadata: Record<string, string> };
  model: { name: string; version: string; sha256: string; probability: number; label: string; log_odds: number;
    intercept: number; top_contributions: Contribution[]; normalized_text: string; preprocessing: string; trained_at: string };
  evidence: EvidenceItem[];
  conflicts: ConflictItem[];
  information_checks: InfoCheck[];
  radar: { direction: string; supporting: string[]; contradicting: string[]; duplicate: string[]; unverified: string[]; missing: InfoCheck[] };
  confidence: Confidence;
  policy: { config: Record<string, unknown>; version: string; result: { decision: string; trust_boundary: string; decisive_check: string; checks: PolicyCheck[] } };
  learned_reliability_snapshot: Learned;
  decision: DecisionKind;
  trust_boundary: Boundary;
  risk_level: string;
  explanation: string;
}

export interface DecisionSummary {
  id: string; created_at: string; input_preview: string; scenario: string | null; decision: DecisionKind;
  trust_boundary: Boundary; risk_level: string; model_probability: number; combined_risk: number;
  decision_confidence: number; review_status: string; human_decision: string | null; conflict_count: number;
  evidence_count: number; has_outcome: boolean; outcome: string | null;
}

export interface Attribution {
  verdict: string; model_correct: boolean; rule_evidence_correct: boolean | null; decision_correct: boolean | null;
  primary_cause: string; error_share: Record<string, number>;
  misleading_evidence: { id: string; label: string; category: string; effective_weight: number; span: string }[];
  helpful_evidence: { id: string; label: string; category: string }[];
  policy_note: string; effect_on_future: string;
  reliability_change?: { model: { before: number; after: number }; categories: Record<string, { before: number; after: number }> };
}

export interface DecisionDetail extends Omit<DecisionSummary, "outcome"> {
  input_text: string; input_metadata: Record<string, string>; model_name: string; model_version: string; model_sha: string;
  rule_score: number; evidence_quality: number; completeness: number; uncertainty: number; explanation: string;
  plain_summary: string; latency_ms: number | null;
  policy_version: string; human_notes: string | null; reviewed_at: string | null; trace: Trace;
  evidence: EvidenceItem[]; conflicts: ConflictItem[];
  outcome: null | { actual_label: string; model_correct: boolean; decision_correct: boolean | null;
    error_attribution: Attribution; notes: string; reviewer: string; created_at: string };
  simulations: { id: string; created_at: string; modifications: Record<string, unknown>; decision_changed: boolean; simulated_decision: string }[];
}

export interface Learned {
  outcomes_used: number;
  model: { alpha: number; beta: number; reliability: number; observations: number; prior_mean: number };
  categories: Record<string, { alpha: number; beta: number; reliability: number; observations: number }>;
  method: string;
}

export interface Scenario { key: string; title: string; summary: string; expected: string; text: string; metadata: Record<string, string> }
export interface CatalogEntry { category: string; label: string; polarity: string; topic: string; weight: number; explanation: string }

export interface SimulationResult {
  hypothetical: true; notice: string; simulation_id?: string;
  modifications: { excluded_evidence: { id: string; label: string; span: string }[]; added_hypothetical: string[];
    metadata_overrides: Record<string, string>; policy_overrides: Record<string, unknown>; model_rescored_on_text: string | null };
  original: { decision: DecisionKind; trust_boundary: Boundary; confidence: Confidence; decisive_check: string; conflicts: number };
  simulated: { decision: DecisionKind; trust_boundary: Boundary; confidence: Confidence; decisive_check: string; conflicts: number;
    evidence: EvidenceItem[]; policy_checks: PolicyCheck[]; explanation: string };
  delta: { model_probability: number; rule_score: number; combined_risk: number; decision_confidence: number };
  decision_changed: boolean;
  policy_changes: { id: string; name: string; before: string; after: string }[];
  why: string;
}

export interface BinaryMetrics {
  n: number; confusion_matrix: { tp: number; fp: number; fn: number; tn: number };
  accuracy: number | null; precision: number | null; recall: number | null; f1: number | null;
  false_positive_rate: number | null; false_negative_rate: number | null; roc_auc?: number; brier_score?: number;
}

export interface OfflineMetrics {
  model_name: string; model_version: string; artifact_sha256: string; trained_at: string; algorithm: string;
  preprocessing: string; selected_C: number; cv_f1_by_C: Record<string, number>; vocabulary_size: number;
  probability_calibration: string;
  calibration_experiment?: { method: string; test_brier_raw: number; test_brier_platt: number; adopted: boolean };
  timing?: { model_fit_seconds: number; calibration_seconds: number; model_inference_ms_per_message: number; hardware: string };
  dataset: { total: number; real_uci_sms_spam: number; synthetic_banking: number; train_size: number; test_size: number;
    heldout_synthetic_templates: string[]; label_meaning: string };
  test_metrics: { overall: BinaryMetrics; real_uci_only: BinaryMetrics; synthetic_heldout_templates_only: BinaryMetrics };
  calibration_curve: { mean_predicted: number; fraction_positive: number }[];
  top_suspicious_features: { feature: string; weight: number }[];
  top_legitimate_features: { feature: string; weight: number }[];
}

export interface SystemSlice {
  n: number; model_alone_accuracy: number; model_alone_errors: number; coverage: number; automatic_decisions: number;
  escalated_to_human: number; automated_accuracy: number | null; wrong_automatic_decisions: number;
  false_rejects_legit_blocked: number; false_approves_fraud_let_through: number; decisions: Record<string, number>;
  escalation_reasons: Record<string, number>; model_errors_caught_by_escalation: number;
}
export interface SystemEvaluation {
  description: string; model_version: string; overall: SystemSlice; real_uci_only: SystemSlice; synthetic_heldout_only: SystemSlice;
  latency_ms: { mean: number; p50: number; p95: number; max: number; note: string };
}

export interface HealthMetrics {
  verified_outcomes: number; note: string; model_on_verified: BinaryMetrics; automated_decisions_on_verified: BinaryMetrics;
  abstentions: number; coverage: number | null;
  calibration_bins: { bin: string; n: number; mean_predicted: number; observed_suspicious_rate: number }[];
  brier_score: number | null; confidence_when_correct: number | null; confidence_when_incorrect: number | null;
  history: { index: number; decision_id: string; at: string; model_accuracy: number; automated_accuracy: number | null; coverage: number }[];
  learned_reliability: Learned; offline_test: OfflineMetrics | null; system_evaluation: SystemEvaluation | null;
}

export interface Stats {
  total_analyses: number; high_risk: number; review_required: number; verified_outcomes: number; open_conflicts: number;
  by_decision: Record<DecisionKind, number>; by_boundary: Record<Boundary, number>; by_risk_level: Record<string, number>;
  activity: { date: string; count: number }[]; evidence_categories: { category: string; count: number }[];
  recent: DecisionSummary[]; avg_confidence: number | null;
}

export interface GraphNode {
  id: string; kind: string; layer: number; label: string; detail?: unknown; polarity?: string; weight?: number;
  duplicate?: boolean; status?: string; severity?: string; boundary?: string; confidence?: number; category?: string;
  checks?: PolicyCheck[]; meta?: Record<string, string>;
}
export interface GraphEdge { id: string; source: string; target: string; kind: string; label: string }

export interface Overview {
  decisions: { id: string; decision: DecisionKind; boundary: Boundary; risk: number; conflicts: number; preview: string }[];
  categories: { id: string; category: string; label: string; count: number; polarity: string }[];
  links: { source: string; target: string; polarity: string }[];
}

export interface ModelInfo {
  model: { name: string; version: string; sha256: string; preprocessing: string; trained_at: string; threshold: number; vocabulary_size: number };
  offline_evaluation: OfflineMetrics | null;
  policy: { version: string; config: Record<string, unknown>; note: string; schema: Record<string, string> };
  system: { app_version: string; database: string; cors_origins: string[]; max_input_chars: number; decisions_stored: number };
  learned_reliability: Learned;
}

export interface AuditEvent { id: number; event_type: string; decision_id: string | null; payload: Record<string, unknown>; created_at: string; prev_hash: string; hash: string }

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { headers: { "Content-Type": "application/json" }, ...init });
  } catch {
    throw new ApiError("Cannot reach the TrustChain backend. Is it running on port 8000?", 0);
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body.errors?.length) msg = body.errors.map((e: { field: string; message: string }) => `${e.field || "input"}: ${e.message}`).join("; ");
      else if (typeof body.detail === "string") msg = body.detail;
    } catch { /* keep default */ }
    throw new ApiError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

const post = <T,>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => request<{ status: string; model_loaded: boolean }>("/health"),
  scenarios: () => request<Scenario[]>("/scenarios"),
  loadDemo: () => request<{ created: { id: string; scenario: string; decision: string; trust_boundary: string }[] }>("/demo/load", { method: "POST" }),
  catalog: () => request<CatalogEntry[]>("/evidence-catalog"),
  analyze: (body: { text: string; sender?: string; channel?: string; sender_verified?: string; scenario?: string }) =>
    post<DecisionDetail>("/analyze", body),
  decisions: (params = "") => request<DecisionSummary[]>(`/decisions${params}`),
  decision: (id: string) => request<DecisionDetail>(`/decisions/${id}`),
  graph: (id: string) => request<{ nodes: GraphNode[]; edges: GraphEdge[] }>(`/decisions/${id}/graph`),
  replay: (id: string) => request<{ decision: DecisionDetail; reproduction: { reproduced: boolean; model_artifact_match: boolean; note?: string;
    fields: Record<string, { stored: unknown; replayed: unknown; match: boolean }> } }>(`/decisions/${id}/replay`),
  simulate: (id: string, body: { exclude_evidence_ids?: string[]; add_evidence_categories?: string[]; sender_verified?: string;
    policy_overrides?: Record<string, unknown>; rescore_model?: boolean }) => post<SimulationResult>(`/decisions/${id}/simulate`, body),
  review: (id: string, body: { final_decision: string; notes: string }) => post<DecisionDetail>(`/decisions/${id}/review`, body),
  outcome: (id: string, body: { actual_label: string; notes: string }) => post<DecisionDetail>(`/decisions/${id}/outcome`, body),
  evidence: (params = "") => request<EvidenceItem[]>(`/evidence${params}`),
  evidenceDna: (id: string) => request<{ evidence: EvidenceItem; trace_record: EvidenceItem; original_input: { text: string; metadata: Record<string, string> };
    decision: DecisionSummary; conflicts: ConflictItem[]; same_fingerprint_elsewhere: { evidence_id: string; decision_id: string; created_at: string; decision: string }[] }>(`/evidence/${id}`),
  verifyEvidence: (id: string, body: { status: string; notes: string }) => post<EvidenceItem>(`/evidence/${id}/verify`, body),
  conflicts: (status = "") => request<(ConflictItem & { evidence: EvidenceItem[]; decision: DecisionSummary })[]>(`/conflicts${status ? `?status=${status}` : ""}`),
  resolveConflict: (id: string, body: { resolution: string; notes: string }) => post<ConflictItem>(`/conflicts/${id}/resolve`, body),
  trustBoundary: () => request<(DecisionSummary & { explanation: string; reasons: PolicyCheck[]; missing: InfoCheck[]; open_conflicts: number; completeness: number; human_notes: string | null })[]>("/trust-boundary"),
  stats: () => request<Stats>("/stats"),
  metrics: () => request<HealthMetrics>("/metrics"),
  overview: () => request<Overview>("/graph/overview"),
  model: () => request<ModelInfo>("/model"),
  updatePolicy: (changes: Record<string, unknown>, note: string) => request<{ version: string }>("/policy", { method: "PUT", body: JSON.stringify({ changes, note }) }),
  auditEvents: (params = "") => request<AuditEvent[]>(`/audit/events${params}`),
  auditVerify: () => request<{ valid: boolean; events_checked: number; head_hash?: string; note: string; broken_at_event?: number }>("/audit/verify"),
};
