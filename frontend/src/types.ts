export type Classification = "non_breaking" | "potentially_breaking" | "breaking";

export function formatClassification(classification: Classification): string {
  switch (classification) {
    case "non_breaking":
      return "Non-breaking";
    case "potentially_breaking":
      return "Potentially breaking";
    case "breaking":
      return "Breaking";
  }
}

export type ImpactStatus =
  | "confirmed_direct"
  | "potential_direct"
  | "potential_downstream"
  | "no_confirmed_impact";

export type ReleaseGate = "SAFE_TO_SHIP" | "REVIEW_REQUIRED" | "BLOCK_RELEASE";

export interface ConsumerImpact {
  consumer_id: string;
  consumer_name: string;
  status: ImpactStatus;
}

export interface Change {
  change_id: string;
  endpoint: string;
  kind: string;
  field?: string | null;
  rule_id: string;
  classification: Classification;
  impacts: ConsumerImpact[];
}

export interface AnalysisInput {
  changes: Change[];
}

export interface ChangeScore {
  change_id: string;
  rule_id: string;
  classification: Classification;
  base_points: number;
  confirmed_direct_ids: string[];
  additional_downstream_ids: string[];
  direct_points: number;
  downstream_points: number;
  uncapped_score: number;
  score: number;
}

export interface ScoringWeights {
  non_breaking: number;
  potentially_breaking: number;
  breaking: number;
  confirmed_direct_each: number;
  confirmed_direct_cap: number;
  potential_downstream_each: number;
  potential_downstream_cap: number;
  change_cap: number;
}

export interface ReleaseScore {
  model_version: string;
  scope: string;
  aggregation: string;
  weights: ScoringWeights;
  release_score: number;
  changes: ChangeScore[];
}

export interface Statement {
  evidence_id: string;
  text: string;
}

export interface Explanation {
  change_id: string;
  source: string;
  fallback_reason?: string | null;
  scope: string;
  statements: Statement[];
}

export interface AnalysisReport {
  input: AnalysisInput;
  risk: ReleaseScore;
  explanations: Explanation[];
}

export interface ConsumerSubscription {
  endpoint: string;
  required_fields: string[];
}

export interface RegisteredConsumer {
  consumer_id: string;
  consumer_name: string;
  tier: "critical" | "standard" | "internal";
  owner: string;
  subscriptions: ConsumerSubscription[];
  depends_on: string[];
}

export interface SpecPreset {
  id: string;
  name: string;
  description: string;
  baseline: string;
  proposed: string;
}

export interface DiffMetadata {
  api_title: string;
  baseline_version: string;
  proposed_version: string;
  endpoints_scanned: number;
  total_changes: number;
  reverted_count: number;
  analyzed_at?: string;
  duration_ms?: number;
  counts: {
    breaking: number;
    potentially_breaking: number;
    non_breaking: number;
  };
}

export interface SpecAnalysisReport {
  report: AnalysisReport;
  gate: ReleaseGate;
  metadata: DiffMetadata;
  consumers: RegisteredConsumer[];
}

export interface WhatIfSpecsReport {
  baseline: AnalysisReport;
  scenario: AnalysisReport;
  baseline_gate: ReleaseGate;
  scenario_gate: ReleaseGate;
  score_delta: number;
  metadata: {
    baseline: DiffMetadata;
    scenario: DiffMetadata;
  };
}

export interface HistoryEntry {
  id: string;
  created_at: string;
  api_title: string;
  baseline_version: string;
  proposed_version: string;
  release_score: number;
  gate: ReleaseGate;
  total_changes: number;
  baseline_spec: string;
  proposed_spec: string;
  snapshot?: SpecAnalysisReport | null;
}

export interface EvaluationCase {
  case_id: string;
  expected: unknown;
  actual: unknown;
  passed: boolean;
}

export interface EvaluationResult {
  passed: number;
  total: number;
  classification: {
    scope: string;
    dataset_version: string;
    total_cases: number;
    confusion_matrix_rows_expected_columns_actual: Record<
      Classification,
      Record<Classification | "unclassified", number>
    >;
    per_class: Record<Classification, { precision: number; recall: number; f1: number }>;
    macro_average: { precision: number; recall: number; f1: number };
    measured_changes: number;
    accuracy: number;
  };
  ai: string;
  cases: EvaluationCase[];
}

export interface HealthStatus {
  status: string;
  version: string;
  model_version: string;
  ai_configured: boolean;
}

export interface AssistantAction {
  label: string;
  tab: "analyzer" | "what-if" | "registry" | "history";
}

export interface AssistantResponse {
  reply: string;
  source: string;
  fallback_reason?: string | null;
  suggestions: string[];
  action?: AssistantAction | null;
}
