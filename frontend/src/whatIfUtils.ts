import type {
  Change,
  ConsumerImpact,
  ImpactStatus,
  ReleaseGate,
  SpecAnalysisReport,
  WhatIfSpecsReport,
} from "./types";

export interface UniqueConsumerImpactSummary {
  consumer_id: string;
  consumer_name: string;
  status: ImpactStatus;
}

export interface ConsumerImpactCounts {
  confirmedDirect: number;
  potentialDirect: number;
  potentialDownstream: number;
  totalAffected: number;
  items: UniqueConsumerImpactSummary[];
}

export interface WhatIfComparison {
  originalChangeCount: number;
  simulatedChangeCount: number;
  originalScore: number;
  simulatedScore: number;
  scoreDelta: number;
  originalGate: ReleaseGate;
  simulatedGate: ReleaseGate;
  originalImpacts: ConsumerImpactCounts;
  simulatedImpacts: ConsumerImpactCounts;
  revertedChanges: Change[];
  remainingChanges: Change[];
  removedConsumers: UniqueConsumerImpactSummary[];
  remainingConsumers: UniqueConsumerImpactSummary[];
}

const STATUS_PRIORITY: Record<ImpactStatus, number> = {
  confirmed_direct: 4,
  potential_downstream: 3,
  potential_direct: 2,
  no_confirmed_impact: 1,
};

export function gateLabel(gate: ReleaseGate): string {
  switch (gate) {
    case "SAFE_TO_SHIP":
      return "Safe to Ship";
    case "REVIEW_REQUIRED":
      return "Review Required";
    default:
      return "Block Release";
  }
}

export function gateOutcomeDescription(gate: ReleaseGate): string {
  switch (gate) {
    case "SAFE_TO_SHIP":
      return "The simulated release is now Safe to Ship (score 0; no confirmed direct or breaking impacts remain).";
    case "REVIEW_REQUIRED":
      return "The simulated release stays in Review Required (score 1–69); coordinate migration with affected consumers before shipping.";
    default:
      return "The simulated release still triggers Block Release (score 70–100); revert or mitigate remaining high-risk changes.";
  }
}

export function sanitizeChangeSelection(
  selectedIds: readonly string[],
  validChanges: readonly Change[]
): string[] {
  const validSet = new Set(validChanges.map((c) => c.change_id));
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const id of selectedIds) {
    if (validSet.has(id) && !seen.has(id)) {
      seen.add(id);
      clean.push(id);
    }
  }
  return clean;
}

export function toggleChangeSelection(
  selectedIds: readonly string[],
  targetId: string,
  validChanges: readonly Change[]
): string[] {
  const clean = sanitizeChangeSelection(selectedIds, validChanges);
  const validSet = new Set(validChanges.map((c) => c.change_id));
  if (!validSet.has(targetId)) {
    return clean;
  }
  return clean.includes(targetId)
    ? clean.filter((id) => id !== targetId)
    : [...clean, targetId];
}

export function collectUniqueImpacts(changes: readonly Change[]): ConsumerImpactCounts {
  const byConsumer = new Map<string, UniqueConsumerImpactSummary>();
  for (const change of changes) {
    for (const impact of change.impacts) {
      if (impact.status === "no_confirmed_impact") continue;
      const existing = byConsumer.get(impact.consumer_id);
      if (
        !existing ||
        STATUS_PRIORITY[impact.status] > STATUS_PRIORITY[existing.status]
      ) {
        byConsumer.set(impact.consumer_id, {
          consumer_id: impact.consumer_id,
          consumer_name: impact.consumer_name,
          status: impact.status,
        });
      }
    }
  }
  const items = Array.from(byConsumer.values()).sort((a, b) =>
    a.consumer_name.localeCompare(b.consumer_name)
  );
  return {
    confirmedDirect: items.filter((i) => i.status === "confirmed_direct").length,
    potentialDirect: items.filter((i) => i.status === "potential_direct").length,
    potentialDownstream: items.filter((i) => i.status === "potential_downstream").length,
    totalAffected: items.length,
    items,
  };
}

export function formatImpactStatusLabel(status: ImpactStatus): string {
  switch (status) {
    case "confirmed_direct":
      return "Confirmed Direct Impact";
    case "potential_downstream":
      return "Potential Downstream Impact";
    case "potential_direct":
      return "Potential Direct Impact";
    default:
      return "No Confirmed Impact";
  }
}

export function formatConsumerSummaryText(counts: ConsumerImpactCounts): string {
  if (counts.totalAffected === 0) {
    return "0 affected (no confirmed or downstream impact)";
  }
  const parts: string[] = [];
  if (counts.confirmedDirect > 0) parts.push(`${counts.confirmedDirect} confirmed direct`);
  if (counts.potentialDownstream > 0) parts.push(`${counts.potentialDownstream} potential downstream`);
  if (counts.potentialDirect > 0) parts.push(`${counts.potentialDirect} potential direct`);
  return `${counts.totalAffected} affected (${parts.join(", ")})`;
}

export function buildWhatIfComparison(
  originalChanges: readonly Change[],
  simData: WhatIfSpecsReport | null,
  currentAnalysis: SpecAnalysisReport | null,
  selectedRevertedIds: readonly string[]
): WhatIfComparison {
  const cleanRevertedSet = new Set(sanitizeChangeSelection(selectedRevertedIds, originalChanges));
  const baselineChanges = simData?.baseline.input.changes ?? originalChanges;
  const originalScore =
    simData?.baseline.risk.release_score ??
    currentAnalysis?.report.risk.release_score ??
    0;
  const originalGate: ReleaseGate =
    simData?.baseline_gate ?? currentAnalysis?.gate ?? "SAFE_TO_SHIP";

  const simulatedChanges = simData ? simData.scenario.input.changes : baselineChanges;
  const simulatedScore = simData ? simData.scenario.risk.release_score : originalScore;
  const simulatedGate: ReleaseGate = simData ? simData.scenario_gate : originalGate;
  const scoreDelta = simData ? simData.score_delta : 0;

  const originalImpacts = collectUniqueImpacts(baselineChanges);
  const simulatedImpacts = collectUniqueImpacts(simulatedChanges);

  const simulatedChangeIdSet = new Set(simulatedChanges.map((c) => c.change_id));
  const revertedChanges = simData
    ? baselineChanges.filter((c) => !simulatedChangeIdSet.has(c.change_id))
    : baselineChanges.filter((c) => cleanRevertedSet.has(c.change_id));
  const remainingChanges = simData
    ? [...simulatedChanges]
    : baselineChanges.filter((c) => !cleanRevertedSet.has(c.change_id));

  const remainingConsumerIdSet = new Set(
    simulatedImpacts.items.map((item) => item.consumer_id)
  );
  const removedConsumers = originalImpacts.items.filter(
    (item) => !remainingConsumerIdSet.has(item.consumer_id)
  );

  return {
    originalChangeCount: baselineChanges.length,
    simulatedChangeCount: simulatedChanges.length,
    originalScore,
    simulatedScore,
    scoreDelta,
    originalGate,
    simulatedGate,
    originalImpacts,
    simulatedImpacts,
    revertedChanges,
    remainingChanges,
    removedConsumers,
    remainingConsumers: simulatedImpacts.items,
  };
}

export function countAffectedByChange(impacts: readonly ConsumerImpact[]): number {
  return impacts.filter((i) => i.status !== "no_confirmed_impact").length;
}
