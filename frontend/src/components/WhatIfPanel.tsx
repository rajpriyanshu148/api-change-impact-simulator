import { motion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Info,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import {
  formatClassification,
  type Change,
  type ChangeScore,
  type SpecAnalysisReport,
  type WhatIfSpecsReport,
} from "../types";
import {
  buildWhatIfComparison,
  countAffectedByChange,
  formatConsumerSummaryText,
  formatImpactStatusLabel,
  gateLabel,
  gateOutcomeDescription,
  sanitizeChangeSelection,
  toggleChangeSelection,
} from "../whatIfUtils";
import { RiskGauge } from "./RiskGauge";

interface WhatIfPanelProps {
  baselineSpec: string;
  proposedSpec: string;
  currentAnalysis: SpecAnalysisReport | null;
  hasPendingSpecEdits?: boolean;
  onReanalyzeSpecs?: () => void;
}

function defaultSelection(changes: readonly Change[]): string[] {
  const risky = changes.filter((c) => c.classification !== "non_breaking");
  return risky.length ? [risky[0].change_id] : [];
}

function classificationBadgeClass(classification: Change["classification"]): string {
  if (classification === "breaking") {
    return "bg-rose-500/15 text-rose-700 dark:text-rose-300";
  }
  if (classification === "potentially_breaking") {
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
  }
  return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
}

function gatePillClass(gate: SpecAnalysisReport["gate"]): string {
  if (gate === "SAFE_TO_SHIP") {
    return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35";
  }
  if (gate === "REVIEW_REQUIRED") {
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35";
  }
  return "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35";
}

export function WhatIfPanel({
  baselineSpec,
  proposedSpec,
  currentAnalysis,
  hasPendingSpecEdits = false,
  onReanalyzeSpecs,
}: WhatIfPanelProps) {
  const changes = currentAnalysis?.report.input.changes ?? [];
  const scoresById = useMemo(
    () =>
      new Map(
        (currentAnalysis?.report.risk.changes ?? []).map((s) => [s.change_id, s])
      ),
    [currentAnalysis]
  );

  const analysisSignature = useMemo(
    () =>
      JSON.stringify([
        baselineSpec,
        proposedSpec,
        currentAnalysis?.metadata.analyzed_at ?? "",
        currentAnalysis?.metadata.total_changes ?? 0,
        changes.map((c) => c.change_id),
        (currentAnalysis?.consumers ?? []).map((c) => c.consumer_id),
      ]),
    [baselineSpec, proposedSpec, currentAnalysis, changes]
  );

  const [revertedIds, setRevertedIds] = useState<string[]>(() =>
    defaultSelection(changes)
  );
  const [simData, setSimData] = useState<WhatIfSpecsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runCounter, setRunCounter] = useState(0);

  const prevSigRef = useRef<string>(analysisSignature);
  const requestSeqRef = useRef(0);

  // Reset selection and purge stale simulation data immediately when source analysis changes.
  useEffect(() => {
    if (prevSigRef.current !== analysisSignature) {
      prevSigRef.current = analysisSignature;
      setRevertedIds(defaultSelection(changes));
      setSimData(null);
      setError(null);
    }
  }, [analysisSignature, changes]);

  const sanitizedRevertedIds = useMemo(
    () => sanitizeChangeSelection(revertedIds, changes),
    [revertedIds, changes]
  );

  const executeSimulation = useCallback(
    async (
      idsToRevert: string[],
      signal?: AbortSignal
    ): Promise<void> => {
      if (!currentAnalysis || !baselineSpec.trim() || !proposedSpec.trim()) {
        setSimData(null);
        return;
      }
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await api.whatIfSpecs(
          baselineSpec,
          proposedSpec,
          idsToRevert,
          false,
          signal
        );
        if (seq === requestSeqRef.current && !signal?.aborted) {
          setSimData(res);
          setRunCounter((n) => n + 1);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (seq === requestSeqRef.current) {
          setSimData(null);
          setError(
            err instanceof Error ? err.message : "What-If simulation failed."
          );
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [baselineSpec, proposedSpec, currentAnalysis]
  );

  // Synchronize backend recalculation when selection or source analysis changes.
  useEffect(() => {
    if (!currentAnalysis || !baselineSpec.trim() || !proposedSpec.trim()) {
      setSimData(null);
      setLoading(false);
      return;
    }
    // Wait one tick if signature changed so revertedIds has been reset to match valid changes.
    if (prevSigRef.current !== analysisSignature) {
      return;
    }
    const controller = new AbortController();
    void executeSimulation(sanitizedRevertedIds, controller.signal);
    return () => controller.abort();
  }, [
    analysisSignature,
    baselineSpec,
    proposedSpec,
    currentAnalysis,
    sanitizedRevertedIds,
    executeSimulation,
  ]);

  const handleToggleRevert = (id: string) => {
    setRevertedIds((prev) => toggleChangeSelection(prev, id, changes));
  };

  const handleRevertAllRisky = () => {
    setRevertedIds(
      changes
        .filter((c) => c.classification !== "non_breaking")
        .map((c) => c.change_id)
    );
  };

  const handleRevertAllChanges = () => {
    setRevertedIds(changes.map((c) => c.change_id));
  };

  const handleKeepAll = () => setRevertedIds([]);

  const comparison = useMemo(
    () =>
      buildWhatIfComparison(
        changes,
        simData,
        currentAnalysis,
        sanitizedRevertedIds
      ),
    [changes, simData, currentAnalysis, sanitizedRevertedIds]
  );

  const topSimulatedChange = simData?.scenario.risk.changes.reduce<
    ChangeScore | undefined
  >((best, curr) => (!best || curr.score > best.score ? curr : best), undefined);

  if (!currentAnalysis) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
        <Sparkles className="w-8 h-8 text-cyan-500 mx-auto" />
        <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
          No Release Analysis Loaded
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
          Run an analysis on the <strong>Release Analyzer</strong> tab first so the
          What-If Simulator has a validated baseline diff and consumer registry state
          to recalculate from.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-400">
            <Sparkles className="w-3.5 h-3.5" />
            Counterfactual Release Simulator · Backend Engine
          </div>
          <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white mt-1">
            What-If Change Mitigation Simulator
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 max-w-2xl">
            Select detected changes to exclude from a simulated release. Each run calls{" "}
            <code className="text-xs font-mono">POST /api/what-if-specs</code> to re-run
            the OpenAPI diff, BFS consumer impact resolver, risk scorer, and release
            gate without modifying your original specifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void executeSimulation(sanitizedRevertedIds)}
            disabled={loading || !currentAnalysis}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <Play className="w-3.5 h-3.5" />
            {loading ? "Recalculating..." : "Run Simulation"}
          </button>
          <button
            type="button"
            onClick={handleRevertAllRisky}
            disabled={
              loading || !changes.some((c) => c.classification !== "non_breaking")
            }
            className="px-3.5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Revert Risky Only
          </button>
          <button
            type="button"
            onClick={handleRevertAllChanges}
            disabled={
              loading ||
              changes.length === 0 ||
              sanitizedRevertedIds.length === changes.length
            }
            className="px-3.5 py-2.5 rounded-xl surface-elevated text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            Revert All ({changes.length})
          </button>
          <button
            type="button"
            onClick={handleKeepAll}
            disabled={loading || sanitizedRevertedIds.length === 0}
            className="px-3.5 py-2.5 rounded-xl surface-elevated text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            Clear Selection
          </button>
        </div>
      </div>

      {hasPendingSpecEdits && (
        <div
          role="status"
          className="glass-panel rounded-2xl px-4 py-3 border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
            <span>
              You edited specifications in the Release Analyzer after the last run. The
              simulator is showing the last analyzed specs until you re-analyze.
            </span>
          </div>
          {onReanalyzeSpecs && (
            <button
              type="button"
              onClick={onReanalyzeSpecs}
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold cursor-pointer"
            >
              Re-analyze Edited Specs
            </button>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="glass-panel rounded-2xl p-4 border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs font-mono flex items-center justify-between gap-3"
        >
          <span>What-If Simulation Error: {error}</span>
          <button
            type="button"
            onClick={() => void executeSimulation(sanitizedRevertedIds)}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-800 dark:text-rose-200 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Score Delta Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 uppercase">
              Original Release
            </span>
            <div className="text-3xl font-display font-bold text-slate-900 dark:text-white mt-1">
              {comparison.originalScore}
              <span className="text-sm text-slate-500 font-mono">/100</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              {comparison.originalChangeCount} change(s)
            </div>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-mono font-semibold border ${gatePillClass(
              comparison.originalGate
            )}`}
          >
            {gateLabel(comparison.originalGate)}
          </span>
        </div>

        <div className="glass-panel rounded-2xl p-5 flex flex-col items-center justify-center gap-1.5">
          <div className="flex items-center justify-center gap-3">
            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
            <motion.div
              key={`${comparison.scoreDelta}-${runCounter}`}
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl border font-mono text-lg font-bold ${
                comparison.scoreDelta < 0
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                  : "surface-elevated text-slate-600 dark:text-slate-300"
              }`}
            >
              {comparison.scoreDelta < 0 ? (
                <TrendingDown className="w-5 h-5" />
              ) : (
                <TrendingUp className="w-5 h-5" />
              )}
              <span>
                {comparison.scoreDelta > 0
                  ? `+${comparison.scoreDelta}`
                  : comparison.scoreDelta}{" "}
                pts
              </span>
            </motion.div>
            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {loading
              ? "Recalculating scenario via backend..."
              : `${sanitizedRevertedIds.length} change(s) selected for rollback`}
          </span>
        </div>

        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 uppercase">
              Simulated Release
            </span>
            <div
              className={`text-3xl font-display font-bold mt-1 ${
                comparison.simulatedScore === 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : comparison.simulatedScore < 70
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {comparison.simulatedScore}
              <span className="text-sm text-slate-500 font-mono">/100</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              {comparison.simulatedChangeCount} remaining change(s)
            </div>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-mono font-semibold border ${gatePillClass(
              comparison.simulatedGate
            )}`}
          >
            {loading ? "Recalculating..." : gateLabel(comparison.simulatedGate)}
          </span>
        </div>
      </div>

      {/* Release Decision Outcome Banner */}
      <div className="glass-panel rounded-2xl px-5 py-3.5 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
        {comparison.simulatedGate === "SAFE_TO_SHIP" ? (
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
        ) : (
          <Info className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" />
        )}
        <div className="space-y-0.5">
          <div>
            {sanitizedRevertedIds.length === 0 ? (
              <span>
                No changes are selected for rollback; the simulated scenario keeps all{" "}
                <strong>{comparison.originalChangeCount}</strong> detected change(s) at{" "}
                <strong>{comparison.simulatedScore}/100</strong> (
                <strong>{gateLabel(comparison.simulatedGate)}</strong>).
              </span>
            ) : (
              <span>
                Reverting <strong>{comparison.revertedChanges.length}</strong> change(s)
                via backend recalculation changes release risk by{" "}
                <strong>{comparison.scoreDelta} pts</strong> (
                {comparison.originalScore}/100 → {comparison.simulatedScore}/100) and
                moves the release decision from{" "}
                <strong>{gateLabel(comparison.originalGate)}</strong> to{" "}
                <strong>{gateLabel(comparison.simulatedGate)}</strong>.
              </span>
            )}
          </div>
          <div className="text-slate-500 dark:text-slate-400">
            {gateOutcomeDescription(comparison.simulatedGate)}
          </div>
        </div>
      </div>

      {/* Original vs Simulated Comparison Table */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Original vs. Simulated Release Comparison
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {simData
              ? `Verified by backend run #${runCounter}`
              : "Awaiting backend response"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono uppercase">
                <th className="py-2.5 pr-4">Metric</th>
                <th className="py-2.5 px-4">Original Release</th>
                <th className="py-2.5 pl-4">Simulated Release</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
              <tr>
                <td className="py-2.5 pr-4 font-semibold text-slate-700 dark:text-slate-300">
                  Detected changes
                </td>
                <td className="py-2.5 px-4 font-mono text-slate-900 dark:text-white">
                  {comparison.originalChangeCount}
                </td>
                <td className="py-2.5 pl-4 font-mono text-slate-900 dark:text-white">
                  {comparison.simulatedChangeCount} remaining ({comparison.revertedChanges.length} reverted)
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-semibold text-slate-700 dark:text-slate-300">
                  Release score
                </td>
                <td className="py-2.5 px-4 font-mono text-slate-900 dark:text-white">
                  {comparison.originalScore}/100
                </td>
                <td className="py-2.5 pl-4 font-mono text-slate-900 dark:text-white">
                  {comparison.simulatedScore}/100 ({comparison.scoreDelta > 0 ? `+${comparison.scoreDelta}` : comparison.scoreDelta} pts)
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-semibold text-slate-700 dark:text-slate-300">
                  Release decision
                </td>
                <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                  {gateLabel(comparison.originalGate)}
                </td>
                <td className="py-2.5 pl-4 font-semibold text-slate-900 dark:text-white">
                  {gateLabel(comparison.simulatedGate)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-semibold text-slate-700 dark:text-slate-300">
                  Consumer impacts
                </td>
                <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300">
                  {formatConsumerSummaryText(comparison.originalImpacts)}
                </td>
                <td className="py-2.5 pl-4 font-mono text-slate-700 dark:text-slate-300">
                  {formatConsumerSummaryText(comparison.simulatedImpacts)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Selection List + Simulated Gauge */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
              Original Detected Changes ({changes.length})
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {sanitizedRevertedIds.length} selected for rollback ·{" "}
              {changes.length - sanitizedRevertedIds.length} retained
            </span>
          </div>

          {changes.length === 0 ? (
            <div className="rounded-xl surface-code p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No changes were detected between the current Baseline and Proposed specs, so
              there are no changes to revert.
            </div>
          ) : (
            <div className="space-y-2.5">
              {changes.map((change) => {
                const isReverted = sanitizedRevertedIds.includes(change.change_id);
                const cScore = scoresById.get(change.change_id);
                const affectedCount = countAffectedByChange(change.impacts);
                return (
                  <motion.div
                    key={change.change_id}
                    layout
                    className={`rounded-xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                      isReverted
                        ? "bg-emerald-500/10 border-emerald-500/40"
                        : "surface-elevated"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-white break-words">
                          {change.endpoint}
                        </span>
                        {change.field && (
                          <code className="text-xs px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300">
                            {change.field}
                          </code>
                        )}
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${classificationBadgeClass(
                            change.classification
                          )}`}
                        >
                          {formatClassification(change.classification)} ·{" "}
                          {cScore?.score ?? 0} pts
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">
                        {change.kind.replace(/_/g, " ")} ({change.rule_id}) · ID:{" "}
                        <code className="font-mono text-[11px]">{change.change_id}</code> ·{" "}
                        {affectedCount} affected consumer(s)
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleRevert(change.change_id)}
                      disabled={loading}
                      aria-pressed={isReverted}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer transition-all shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                        isReverted
                          ? "bg-emerald-600 text-white border-emerald-700 shadow-sm"
                          : "surface-code text-slate-700 dark:text-slate-200 hover:border-cyan-500/50"
                      }`}
                    >
                      {isReverted ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Selected for Rollback
                        </>
                      ) : (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          Simulate Revert
                        </>
                      )}
                    </button>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5">
          <RiskGauge
            title="Simulated Release Score"
            score={comparison.simulatedScore}
            changeScore={topSimulatedChange}
            classification={topSimulatedChange?.classification}
          />
        </div>
      </div>

      {/* Reverted vs Remaining Changes & Consumer Impact Delta */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Changes: Reverted vs. Remaining
          </h3>
          <div className="grid grid-cols-1 gap-3.5 text-xs">
            <div className="rounded-xl surface-elevated p-3.5 space-y-2">
              <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-300 uppercase">
                Reverted ({comparison.revertedChanges.length})
              </div>
              {comparison.revertedChanges.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  No changes reverted.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {comparison.revertedChanges.map((c) => (
                    <li
                      key={c.change_id}
                      className="text-slate-700 dark:text-slate-200 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5"
                    >
                      <span className="font-mono break-words min-w-0">
                        {c.endpoint} {c.field ? `(${c.field})` : ""}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${classificationBadgeClass(
                          c.classification
                        )}`}
                      >
                        {formatClassification(c.classification)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl surface-elevated p-3.5 space-y-2">
              <div className="font-mono font-semibold text-slate-700 dark:text-slate-300 uppercase">
                Remaining ({comparison.remainingChanges.length})
              </div>
              {comparison.remainingChanges.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  No changes remain in the simulated release.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {comparison.remainingChanges.map((c) => (
                    <li
                      key={c.change_id}
                      className="text-slate-700 dark:text-slate-200 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5"
                    >
                      <span className="font-mono break-words min-w-0">
                        {c.endpoint} {c.field ? `(${c.field})` : ""}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${classificationBadgeClass(
                          c.classification
                        )}`}
                      >
                        {formatClassification(c.classification)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-cyan-500" />
            Consumer Impacts: Removed vs. Remaining
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl surface-elevated p-3.5 space-y-2">
              <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-300 uppercase">
                Impacts Removed ({comparison.removedConsumers.length})
              </div>
              {comparison.removedConsumers.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  No consumer impacts eliminated by the current selection.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {comparison.removedConsumers.map((c) => (
                    <li
                      key={c.consumer_id}
                      className="text-slate-700 dark:text-slate-200 flex flex-col"
                    >
                      <span className="font-semibold">{c.consumer_name}</span>
                      <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                        {formatImpactStatusLabel(c.status)} cleared
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl surface-elevated p-3.5 space-y-2">
              <div className="font-mono font-semibold text-slate-700 dark:text-slate-300 uppercase">
                Impacts Remaining ({comparison.remainingConsumers.length})
              </div>
              {comparison.remainingConsumers.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  No confirmed or downstream consumer impacts remain.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {comparison.remainingConsumers.map((c) => (
                    <li
                      key={c.consumer_id}
                      className="text-slate-700 dark:text-slate-200 flex flex-col"
                    >
                      <span className="font-semibold">{c.consumer_name}</span>
                      <span className="text-[11px] font-mono text-amber-700 dark:text-amber-300">
                        {formatImpactStatusLabel(c.status)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
