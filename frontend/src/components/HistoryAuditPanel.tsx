import { motion } from "motion/react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import {
  formatClassification,
  type Classification,
  type EvaluationResult,
  type HistoryEntry,
} from "../types";
import { formatImpactStatusLabel, gateLabel } from "../whatIfUtils";

const CLASSES: Classification[] = [
  "non_breaking",
  "potentially_breaking",
  "breaking",
];

interface HistoryAuditPanelProps {
  history: HistoryEntry[];
  loading?: boolean;
  error?: string | null;
  onRefreshHistory?: () => Promise<void> | void;
  onHistoryChange: (entries: HistoryEntry[]) => void;
  onLoadHistoryEntry: (entry: HistoryEntry) => void;
}

export function HistoryAuditPanel({
  history,
  loading = false,
  error = null,
  onRefreshHistory,
  onHistoryChange,
  onLoadHistoryEntry,
}: HistoryAuditPanelProps) {
  const [evalData, setEvalData] = useState<EvaluationResult | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [inspectedEntry, setInspectedEntry] = useState<HistoryEntry | null>(null);
  const [inspectLoadingId, setInspectLoadingId] = useState<string | null>(null);

  const loadEval = async (refresh = false) => {
    setRefreshing(refresh);
    setEvalError(null);
    try {
      const res = await api.evaluation(refresh);
      setEvalData(res);
    } catch (err) {
      setEvalError(
        err instanceof Error ? err.message : "Failed to load evaluation results."
      );
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadEval(false);
  }, []);

  const handleInspect = async (entry: HistoryEntry) => {
    if (inspectedEntry?.id === entry.id) {
      setInspectedEntry(null);
      return;
    }
    setHistoryError(null);
    if (entry.snapshot) {
      setInspectedEntry(entry);
      return;
    }
    setInspectLoadingId(entry.id);
    try {
      const full = await api.getHistoryEntry(entry.id);
      setInspectedEntry(full);
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : `Failed to load history record #${entry.id}.`
      );
    } finally {
      setInspectLoadingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setHistoryError(null);
    setDeletingId(id);
    try {
      const updated = await api.deleteHistoryEntry(id);
      onHistoryChange(updated);
      setConfirmDeleteId(null);
      if (inspectedEntry?.id === id) {
        setInspectedEntry(null);
      }
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : "Failed to delete history entry."
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleClear = async () => {
    setHistoryError(null);
    try {
      const updated = await api.clearHistory();
      onHistoryChange(updated);
      setConfirmClearAll(false);
      setInspectedEntry(null);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : "Failed to clear history.");
    }
  };

  const combinedError = historyError ?? error;
  const matrix = evalData?.classification.confusion_matrix_rows_expected_columns_actual;

  return (
    <div className="space-y-6">
      {/* Saved Analysis History */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5 text-cyan-500" />
            </div>
            <div>
              <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                Release Analysis History ({history.length})
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Stored in local JSON (<code className="font-mono">data/history.json</code>, max 25 runs) with preserved analysis snapshots, scores, consumer impacts, and audit evidence.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRefreshHistory && (
              <button
                type="button"
                onClick={() => void onRefreshHistory()}
                disabled={loading}
                className="px-3 py-2 rounded-xl surface-elevated text-xs font-mono text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                {loading ? "Loading..." : "Refresh"}
              </button>
            )}

            {history.length > 0 &&
              (confirmClearAll ? (
                <div className="flex items-center gap-2 rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-1.5">
                  <span className="text-xs font-semibold text-rose-700 dark:text-rose-200">
                    Delete all {history.length} records?
                  </span>
                  <button
                    type="button"
                    onClick={handleClear}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2.5 py-1 rounded-lg surface-elevated text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="px-3.5 py-2 rounded-xl surface-elevated text-xs font-mono text-rose-600 dark:text-rose-400 flex items-center gap-1.5 cursor-pointer hover:border-rose-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear History
                </button>
              ))}
          </div>
        </div>

        {combinedError && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-4 py-2.5 text-xs font-mono text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              {combinedError}
            </span>
            {onRefreshHistory && (
              <button
                type="button"
                onClick={() => void onRefreshHistory()}
                className="px-2.5 py-1 rounded bg-rose-500/20 border border-rose-500/40 text-rose-800 dark:text-rose-200 cursor-pointer"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {loading && history.length === 0 ? (
          <div className="rounded-xl surface-code p-8 text-center text-sm font-mono text-slate-500 dark:text-slate-400">
            Loading persisted analysis history...
          </div>
        ) : history.length === 0 && !combinedError ? (
          <div className="rounded-xl surface-code p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No saved runs yet. Click <strong>Analyze Release Impact</strong> in the{" "}
            <strong>Release Analyzer</strong> tab to record an immutable analysis snapshot here.
          </div>
        ) : (
          <div className="space-y-3">
            {history.map((entry) => {
              const isInspecting = inspectedEntry?.id === entry.id;
              const snap = isInspecting ? inspectedEntry?.snapshot : entry.snapshot;
              return (
                <div
                  key={entry.id}
                  className="rounded-xl surface-elevated p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white break-words">
                          {entry.api_title}
                        </span>
                        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          {entry.baseline_version} → {entry.proposed_version}
                        </span>
                        <span
                          className={`text-[11px] font-mono px-2 py-0.5 rounded-full ${
                            entry.release_score === 0
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : entry.release_score < 70
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {entry.release_score}/100 · {gateLabel(entry.gate)}
                        </span>
                        {entry.snapshot && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border border-cyan-500/25">
                            Immutable Snapshot
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1">
                        ID #{entry.id} · {new Date(entry.created_at).toLocaleString()} ·{" "}
                        {entry.total_changes} change(s)
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleInspect(entry)}
                        disabled={inspectLoadingId === entry.id}
                        className="px-3 py-1.5 rounded-lg surface-code text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                      >
                        {isInspecting ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            Hide Snapshot
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5 text-cyan-500" />
                            {inspectLoadingId === entry.id
                              ? "Loading..."
                              : "Inspect Snapshot"}
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onLoadHistoryEntry(entry)}
                        className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-xs font-semibold text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Open in Analyzer
                      </button>

                      {confirmDeleteId === entry.id ? (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-rose-500/10 border border-rose-500/35 px-2 py-1">
                          <span className="text-[11px] font-mono text-rose-700 dark:text-rose-300">
                            Delete #{entry.id} ({entry.api_title})?
                          </span>
                          <button
                            type="button"
                            disabled={deletingId === entry.id}
                            onClick={() => handleDelete(entry.id)}
                            className="px-2 py-1 rounded bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                          >
                            {deletingId === entry.id ? "Deleting..." : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded surface-code text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(entry.id)}
                          className="p-1.5 rounded-lg surface-code text-rose-600 dark:text-rose-400 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                          aria-label={`Delete history entry ${entry.id}`}
                          title={`Delete entry #${entry.id} (${entry.api_title})`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isInspecting && (
                    <div className="rounded-xl surface-code p-4 space-y-3 border border-cyan-500/25">
                      {!snap ? (
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          Legacy history record without stored snapshot. Open in Analyzer to evaluate against current registry.
                        </p>
                      ) : snap.report.input.changes.length === 0 ? (
                        <p className="text-xs font-mono text-emerald-700 dark:text-emerald-300">
                          Preserved Snapshot: 0 contract changes detected · Score 0/100 ({gateLabel(snap.gate)}).
                        </p>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                            <span>
                              Preserved Snapshot ({snap.report.input.changes.length} change(s) · {snap.metadata.endpoints_scanned} endpoint(s) scanned)
                            </span>
                            {snap.metadata.analyzed_at && (
                              <span>
                                Analyzed: {new Date(snap.metadata.analyzed_at).toLocaleString()}
                                {typeof snap.metadata.duration_ms === "number"
                                  ? ` (${snap.metadata.duration_ms.toFixed(2)} ms)`
                                  : ""}
                              </span>
                            )}
                          </div>

                          {snap.report.input.changes.map((ch, idx) => {
                            const sc = snap.report.risk.changes[idx];
                            const exp = snap.report.explanations[idx];
                            const affected = ch.impacts.filter(
                              (i) => i.status !== "no_confirmed_impact"
                            );
                            return (
                              <div
                                key={ch.change_id}
                                className="rounded-lg surface-elevated p-3 space-y-2 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                                      {ch.endpoint}
                                    </span>
                                    {ch.field && (
                                      <code className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-mono">
                                        {ch.field}
                                      </code>
                                    )}
                                    <span className="font-mono px-2 py-0.5 rounded-full bg-slate-500/15 text-slate-700 dark:text-slate-300">
                                      {formatClassification(ch.classification)} · {ch.rule_id}
                                    </span>
                                  </div>
                                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                                    {sc?.score ?? 0}/100 (Base +{sc?.base_points ?? 0}, Direct +{sc?.direct_points ?? 0}, Downstream +{sc?.downstream_points ?? 0})
                                  </span>
                                </div>

                                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                                  <strong>Affected consumers:</strong>{" "}
                                  {affected.length === 0
                                    ? "None"
                                    : affected
                                        .map(
                                          (imp) =>
                                            `${imp.consumer_name} (${formatImpactStatusLabel(
                                              imp.status
                                            )})`
                                        )
                                        .join(" · ")}
                                </div>

                                {exp?.statements?.length > 0 && (
                                  <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 list-disc pl-4">
                                    {exp.statements.map((st) => (
                                      <li key={st.evidence_id}>
                                        {st.text}{" "}
                                        <code className="font-mono text-cyan-700 dark:text-cyan-300">
                                          [{st.evidence_id}]
                                        </code>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {evalError && (
        <div
          role="alert"
          className="glass-panel rounded-2xl p-4 border-rose-500/40 text-xs font-mono text-rose-700 dark:text-rose-300"
        >
          {evalError}
        </div>
      )}

      {/* Engine Verification & Confusion Matrix */}
      {evalData && matrix && (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6 text-emerald-500" />
              </div>
              <div>
                <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-emerald-600 dark:text-emerald-400">
                  Core Engine Verification
                </span>
                <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                  {evalData.passed} of {evalData.total} Automated Checks Passed
                </h3>
                <p className="text-xs font-mono text-slate-600 dark:text-slate-400 mt-0.5">
                  {evalData.classification.scope}
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => loadEval(true)}
              disabled={refreshing}
              className="px-4 py-2.5 rounded-xl surface-elevated text-xs font-mono text-cyan-700 dark:text-cyan-300 flex items-center gap-2 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? "Running Checks..." : "Re-run Verification Live"}
            </motion.button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                3×3 Classification Matrix ({(evalData.classification.accuracy * 100).toFixed(0)}% on{" "}
                {evalData.classification.total_cases ?? evalData.classification.measured_changes} synthetic fixtures)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono border-collapse">
                  <thead>
                    <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2 text-left">Expected \ Actual</th>
                      {CLASSES.map((c) => (
                        <th key={c} className="py-2 text-center px-2">
                          {formatClassification(c)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {CLASSES.map((row) => (
                      <tr
                        key={row}
                        className="border-b border-slate-200/70 dark:border-slate-800/60"
                      >
                        <td className="py-3 text-slate-700 dark:text-slate-300 font-medium">
                          {formatClassification(row)}
                        </td>
                        {CLASSES.map((col) => {
                          const val = matrix[row]?.[col] ?? 0;
                          const isDiag = row === col;
                          return (
                            <td key={col} className="py-2 px-2 text-center">
                              <span
                                className={`inline-flex w-9 h-9 items-center justify-center rounded-lg font-bold ${
                                  isDiag && val > 0
                                    ? "bg-emerald-500/20 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                                    : val > 0
                                    ? "bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-300"
                                    : "surface-elevated text-slate-500"
                                }`}
                              >
                                {val}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-7 glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Verification Test Cases ({evalData.cases.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[300px] overflow-y-auto pr-1">
                {evalData.cases.map((tc) => (
                  <div
                    key={tc.case_id}
                    className="rounded-xl surface-elevated px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono text-xs text-slate-800 dark:text-slate-200 break-all">
                      {tc.case_id}
                    </span>
                    {tc.passed ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-md border border-emerald-500/30 shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        PASS
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-rose-700 dark:text-rose-300 bg-rose-500/15 px-2 py-0.5 rounded-md border border-rose-500/30 shrink-0">
                        <XCircle className="w-3 h-3" />
                        FAIL
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
