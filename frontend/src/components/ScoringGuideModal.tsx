import { AnimatePresence, motion } from "motion/react";
import { BookOpen, Calculator, GitBranch, ShieldCheck, Sparkles, X } from "lucide-react";
import { useEffect } from "react";

interface ScoringGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export function ScoringGuideModal({ open, onClose }: ScoringGuideModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="scoring-guide-title"
            initial={{ scale: 0.95, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel rounded-2xl max-w-2xl w-full p-6 space-y-5 max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5 text-cyan-500" />
                </div>
                <div>
                  <h2
                    id="scoring-guide-title"
                    className="text-xl font-display font-bold text-slate-900 dark:text-white"
                  >
                    How API Change Impact Analysis Works
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Technical overview of OpenAPI comparison, BFS dependency tracing, risk scoring, and optional AI ordering
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg surface-elevated text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                aria-label="Close guide"
                title="Close (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl surface-elevated p-3.5 space-y-1.5">
                <div className="text-xs font-mono font-bold text-cyan-600 dark:text-cyan-400">
                  STEP 1 · OPENAPI DIFF
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Parses Baseline and Proposed OpenAPI 3.0/3.1 JSON or YAML specs, resolves local <code className="font-mono">$ref</code> and <code className="font-mono">allOf</code> schemas, and classifies operations, request fields, 2xx responses, and types.
                </p>
              </div>
              <div className="rounded-xl surface-elevated p-3.5 space-y-1.5">
                <div className="text-xs font-mono font-bold text-amber-600 dark:text-amber-400">
                  STEP 2 · BFS DEPENDENCY
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Matches each delta against registered consumer subscriptions (<code className="font-mono">confirmed_direct</code>, <code className="font-mono">potential_direct</code>, <code className="font-mono">no_confirmed_impact</code>) and runs <code className="font-mono">deque</code> BFS to trace <code className="font-mono">potential_downstream</code> services.
                </p>
              </div>
              <div className="rounded-xl surface-elevated p-3.5 space-y-1.5">
                <div className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  STEP 3 · SCORE &amp; WHAT-IF
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Computes deterministic 0–100 scores and release gates. Use the What-If Simulator to test reverting selected changes via backend recomputation.
                </p>
              </div>
            </div>

            <div className="rounded-xl surface-code p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Calculator className="w-4 h-4 text-cyan-500" />
                Deterministic Scoring Formula (0–100)
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                This score is a deterministic risk indicator, not a statistical probability of failure.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                <div className="rounded-lg surface-elevated p-2.5">
                  <div className="text-slate-500 dark:text-slate-400">1. Base Risk</div>
                  <div className="text-slate-900 dark:text-white mt-1">
                    Non-breaking: <strong>0</strong>
                    <br />
                    Potentially breaking: <strong>30</strong>
                    <br />
                    Breaking: <strong>60</strong>
                  </div>
                </div>
                <div className="rounded-lg surface-elevated p-2.5">
                  <div className="text-slate-500 dark:text-slate-400">2. Direct Impact</div>
                  <div className="text-slate-900 dark:text-white mt-1">
                    <strong>+25 pts</strong> per unique confirmed direct consumer (cap <strong>40</strong>; potential direct adds 0)
                  </div>
                </div>
                <div className="rounded-lg surface-elevated p-2.5">
                  <div className="text-slate-500 dark:text-slate-400">3. Downstream impact</div>
                  <div className="text-slate-900 dark:text-white mt-1">
                    Downstream impact: <strong>+5</strong> per additional potential downstream consumer (cap <strong>15</strong>).
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                The Release Score equals the maximum individual change score (capped at 100), or 0 when no changes exist.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3">
                <div className="font-mono font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />0 · SAFE TO SHIP
                </div>
                <p className="text-slate-700 dark:text-slate-300 mt-1">
                  Release risk score is 0 (no confirmed direct or breaking impacts).
                </p>
              </div>
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3">
                <div className="font-mono font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5" />1–69 · REVIEW REQUIRED
                </div>
                <p className="text-slate-700 dark:text-slate-300 mt-1">
                  Potentially breaking or scoped consumer impacts detected; coordinate rollout.
                </p>
              </div>
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3">
                <div className="font-mono font-bold text-rose-700 dark:text-rose-300">
                  70–100 · BLOCK RELEASE
                </div>
                <p className="text-slate-700 dark:text-slate-300 mt-1">
                  High-severity contract change (score 70–100) with confirmed direct or potential downstream impacts.
                </p>
              </div>
            </div>

            <div className="rounded-xl surface-elevated p-3.5 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
              <Sparkles className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" />
              <div>
                <strong>Optional AI-Assisted Evidence Ordering:</strong> When enabled and configured on the server, OpenAI only reorders existing deterministic evidence statements. It never calculates risk scores, classifies API changes, or generates mitigation advice—if unavailable, the deterministic template fallback is used automatically.
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
