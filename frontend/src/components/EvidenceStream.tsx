import { motion, AnimatePresence } from "motion/react";
import { CheckCircle2, FileCheck2, Info, ShieldAlert, Sparkles, Terminal } from "lucide-react";
import type { Explanation } from "../types";

interface EvidenceStreamProps {
  explanation?: Explanation;
  highlightConsumerName?: string | null;
}

function formatExplanationSource(explanation: Explanation): {
  label: string;
  detail: string;
  isFallback: boolean;
} {
  if (explanation.source === "ai_ordered") {
    return {
      label: "AI Ordering Confirmed",
      detail:
        "Backend confirmed AI-assisted evidence ordering (`source: ai_ordered`). Classifications, risk scores, and mitigation statements remain deterministic.",
      isFallback: false,
    };
  }

  switch (explanation.fallback_reason) {
    case "model_unavailable_or_malformed":
      return {
        label: "Deterministic Fallback (AI unavailable)",
        detail:
          "The optional AI orderer could not be reached or returned malformed output, so deterministic template ordering was used safely.",
        isFallback: true,
      };
    case "invalid_evidence_order":
      return {
        label: "Deterministic Fallback (invalid AI order)",
        detail:
          "The AI response did not reference every evidence ID exactly once, so deterministic template ordering was used safely.",
        isFallback: true,
      };
    default:
      return {
        label: "Deterministic Template (AI not configured)",
        detail:
          "Using deterministic backend ordering because optional AI credentials are not configured. Risk scores, classifications, and mitigations are always backend-computed.",
        isFallback: true,
      };
  }
}

export function EvidenceStream({
  explanation,
  highlightConsumerName,
}: EvidenceStreamProps) {
  if (!explanation) {
    return (
      <div className="glass-panel rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-400 font-mono">
        No explanation statements were generated because no API changes were detected.
      </div>
    );
  }

  const sourceInfo = formatExplanationSource(explanation);

  return (
    <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-400">
            Evidence-Cited Audit Trail
          </span>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mt-0.5">
            Why This Score Was Assigned
          </h3>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border ${
            sourceInfo.isFallback
              ? "surface-elevated text-slate-700 dark:text-slate-300"
              : "bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
          }`}
          title={sourceInfo.detail}
        >
          {sourceInfo.isFallback ? (
            <Sparkles className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          )}
          <span>{sourceInfo.label}</span>
        </span>
      </div>

      <div className="rounded-xl surface-code px-3.5 py-2.5 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
        <Info className="w-3.5 h-3.5 text-cyan-500 shrink-0 mt-0.5" />
        <span>{sourceInfo.detail}</span>
      </div>

      <div className="space-y-2.5">
        <AnimatePresence mode="popLayout">
          {explanation.statements.map((stmt, idx) => {
            const isMitigation = stmt.evidence_id.endsWith(":mitigation");
            const isHighlighted =
              highlightConsumerName &&
              stmt.text
                .toLowerCase()
                .includes(highlightConsumerName.toLowerCase());

            return (
              <motion.div
                key={stmt.evidence_id}
                layout
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ delay: idx * 0.03, duration: 0.2 }}
                className={`rounded-xl p-3.5 border transition-colors ${
                  isMitigation
                    ? "bg-amber-500/10 border-amber-500/35"
                    : isHighlighted
                    ? "bg-cyan-500/15 border-cyan-500/50"
                    : "surface-elevated"
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {isMitigation ? (
                      <ShieldAlert className="w-4 h-4 text-amber-500" />
                    ) : (
                      <FileCheck2 className="w-4 h-4 text-cyan-500" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed break-words">
                      {stmt.text}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-cyan-700 dark:text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded">
                        <Terminal className="w-3 h-3 shrink-0" />
                        <span className="break-all">{stmt.evidence_id}</span>
                      </span>
                      {isMitigation && (
                        <span className="text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-300">
                          RECOMMENDED MITIGATION
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
