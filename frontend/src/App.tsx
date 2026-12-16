import { AnimatePresence, motion } from "motion/react";
import {
  AlertOctagon,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Code2,
  Download,
  FileJson,
  FileText,
  GitCompareArrows,
  Info,
  Layers,
  Loader2,
  Play,
  Radar,
  Terminal,
  Upload,
  Users,
  Wand2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { BlastGraph } from "./components/BlastGraph";
import { CursorTracker } from "./components/CursorTracker";
import { EvidenceStream } from "./components/EvidenceStream";
import { HistoryAuditPanel } from "./components/HistoryAuditPanel";
import { ProjectChatbot } from "./components/ProjectChatbot";
import { RegistryPanel } from "./components/RegistryPanel";
import { RiskGauge } from "./components/RiskGauge";
import { ScoringGuideModal } from "./components/ScoringGuideModal";
import { ThemeBulb } from "./components/ThemeBulb";
import { WhatIfPanel } from "./components/WhatIfPanel";
import { exportAsHtml, exportAsJson, exportAsMarkdown } from "./exportReport";
import { validateUploadedSpecFile } from "./uploadUtils";
import {
  formatClassification,
  type HealthStatus,
  type HistoryEntry,
  type RegisteredConsumer,
  type ReleaseGate,
  type SpecAnalysisReport,
  type SpecPreset,
} from "./types";

type TabId = "analyzer" | "what-if" | "registry" | "history";

type AnalysisStatus =
  | { kind: "idle" }
  | { kind: "analyzing" }
  | { kind: "success"; message: string }
  | { kind: "no_changes"; message: string }
  | { kind: "error"; category: string; message: string };

const TABS: { id: TabId; label: string; icon: typeof Radar }[] = [
  { id: "analyzer", label: "Release Analyzer", icon: Radar },
  { id: "what-if", label: "What-If Simulator", icon: GitCompareArrows },
  { id: "registry", label: "Consumer Registry", icon: Users },
  { id: "history", label: "History & Audit", icon: Clock },
];

function gateBannerStyle(gate: ReleaseGate) {
  if (gate === "SAFE_TO_SHIP") {
    return {
      title: "SAFE TO SHIP",
      subtitle:
        "No Breaking, Potentially breaking, or confirmed direct consumer impacts detected in this specification comparison.",
      classes:
        "bg-emerald-500/10 border-emerald-500/35 text-emerald-900 dark:text-emerald-200",
      icon: CheckCircle2,
      iconColor: "text-emerald-500",
    };
  }
  if (gate === "REVIEW_REQUIRED") {
    return {
      title: "REVIEW REQUIRED BEFORE RELEASE",
      subtitle:
        "Potentially breaking changes or scoped consumer impacts detected. Review affected consumers or simulate reverting changes before release.",
      classes:
        "bg-amber-500/10 border-amber-500/35 text-amber-950 dark:text-amber-200",
      icon: AlertTriangle,
      iconColor: "text-amber-500",
    };
  }
  return {
    title: "BLOCK RELEASE — HIGH-RISK IMPACT",
    subtitle:
      "High-severity contract changes (score 70–100) detected with confirmed direct or potential downstream impacts. Mitigate or coordinate consumer migration before release.",
    classes:
      "bg-rose-500/10 border-rose-500/40 text-rose-950 dark:text-rose-200",
    icon: AlertOctagon,
    iconColor: "text-rose-500",
  };
}

function classifyAnalysisError(raw: string): { category: string; message: string } {
  const lower = raw.toLowerCase();
  if (lower.includes("invalid json")) {
    return { category: "Invalid JSON Specification", message: raw };
  }
  if (lower.includes("invalid yaml")) {
    return { category: "Invalid YAML Specification", message: raw };
  }
  if (
    lower.includes("paths") ||
    lower.includes("openapi") ||
    lower.includes("cannot be empty") ||
    lower.includes("malformed") ||
    lower.includes("unsupported")
  ) {
    return { category: "Unsupported or Malformed OpenAPI Input", message: raw };
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network") ||
    lower.includes("http 5")
  ) {
    return {
      category: "Network / Server Error",
      message: `Unable to complete analysis with the FastAPI backend (${raw}). Verify the server is running and try again.`,
    };
  }
  return { category: "Analysis Failed", message: raw };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem("impact-theme");
    return saved ? saved === "dark" : true;
  });
  const [activeTab, setActiveTab] = useState<TabId>("analyzer");
  const [guideOpen, setGuideOpen] = useState(false);

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [presets, setPresets] = useState<SpecPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>("users-service");
  const [baselineSpec, setBaselineSpec] = useState<string>("");
  const [proposedSpec, setProposedSpec] = useState<string>("");
  const [analyzedSpecs, setAnalyzedSpecs] = useState<{
    baseline: string;
    proposed: string;
  } | null>(null);
  const [baselineFileInfo, setBaselineFileInfo] = useState<string | null>(null);
  const [proposedFileInfo, setProposedFileInfo] = useState<string | null>(null);
  const [explainWithAi, setExplainWithAi] = useState(false);

  const [analysis, setAnalysis] = useState<SpecAnalysisReport | null>(null);
  const [consumers, setConsumers] = useState<RegisteredConsumer[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [selectedChangeIdx, setSelectedChangeIdx] = useState(0);
  const [selectedConsumerId, setSelectedConsumerId] = useState<string | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [showSpecEditor, setShowSpecEditor] = useState(true);

  const [analyzing, setAnalyzing] = useState(false);
  const [analysisStatus, setAnalysisStatus] = useState<AnalysisStatus>({ kind: "idle" });
  const [exportStatus, setExportStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const baselineFileRef = useRef<HTMLInputElement>(null);
  const proposedFileRef = useRef<HTMLInputElement>(null);
  const analyzingRef = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
      localStorage.setItem("impact-theme", "dark");
    } else {
      root.classList.remove("dark");
      localStorage.setItem("impact-theme", "light");
    }
  }, [isDark]);

  const refreshHistory = async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const entries = await api.listHistory();
      setHistory(entries);
    } catch (err) {
      setHistoryError(
        err instanceof Error
          ? err.message
          : "Unable to load analysis history from backend."
      );
    } finally {
      setHistoryLoading(false);
    }
  };

  // Initial bootstrap: health, presets, consumers, history, and starter spec analysis
  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
    api.listConsumers().then(setConsumers).catch(() => setConsumers([]));
    void refreshHistory();

    api
      .presets()
      .then((list) => {
        setPresets(list);
        if (list.length > 0) {
          const starter = list[0];
          setActivePresetId(starter.id);
          setBaselineSpec(starter.baseline);
          setProposedSpec(starter.proposed);
          return runAnalysis(starter.baseline, starter.proposed, false, false);
        }
      })
      .catch((err) => {
        const raw = err instanceof Error ? err.message : "Failed to initialize platform";
        setAnalysisStatus({
          kind: "error",
          ...classifyAnalysisError(raw),
        });
      });
  }, []);

  const runAnalysis = async (
    baseText = baselineSpec,
    propText = proposedSpec,
    aiFlag = explainWithAi,
    saveToHistory = true
  ) => {
    if (analyzingRef.current) return;
    analyzingRef.current = true;
    setAnalyzing(true);
    setAnalysisStatus({ kind: "analyzing" });
    setExportStatus(null);
    setSelectedConsumerId(null);
    setSelectedChangeIdx(0);
    try {
      const res = await api.analyzeSpecs(baseText, propText, aiFlag, saveToHistory);
      setAnalysis(res);
      setAnalyzedSpecs({ baseline: baseText, proposed: propText });
      setConsumers(res.consumers);
      if (res.metadata.total_changes === 0) {
        setAnalysisStatus({
          kind: "no_changes",
          message: `Analysis complete — scanned ${res.metadata.endpoints_scanned} endpoint(s) and detected no contract changes.`,
        });
      } else {
        setAnalysisStatus({
          kind: "success",
          message: `Analysis complete — scanned ${res.metadata.endpoints_scanned} endpoint(s) and detected ${res.metadata.total_changes} change(s).`,
        });
      }
      if (saveToHistory) {
        const updatedHist = await api.listHistory();
        setHistory(updatedHist);
      }
    } catch (err) {
      // Never retain or display a stale successful analysis state when the backend request fails
      setAnalysis(null);
      setAnalyzedSpecs(null);
      const raw = err instanceof Error ? err.message : "Failed to analyze specifications";
      setAnalysisStatus({
        kind: "error",
        ...classifyAnalysisError(raw),
      });
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  };

  const applyPreset = (preset: SpecPreset) => {
    if (analyzingRef.current) return;
    setActivePresetId(preset.id);
    setBaselineSpec(preset.baseline);
    setProposedSpec(preset.proposed);
    setBaselineFileInfo(null);
    setProposedFileInfo(null);
    runAnalysis(preset.baseline, preset.proposed, explainWithAi, false);
  };

  const handleFileUpload = (
    file: File | undefined,
    target: "baseline" | "proposed"
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? "");
      const check = validateUploadedSpecFile(file.name, file.size, content);
      if (!check.valid) {
        setAnalysisStatus({
          kind: "error",
          category: "File Upload Rejected",
          message:
            check.error ??
            `Could not accept "${file.name}". Existing specification content was preserved.`,
        });
        return;
      }
      setActivePresetId("custom");
      const info = `Loaded ${file.name} (${formatBytes(file.size)})`;
      if (target === "baseline") {
        setBaselineSpec(content);
        setBaselineFileInfo(info);
      } else {
        setProposedSpec(content);
        setProposedFileInfo(info);
      }
    };
    reader.onerror = () => {
      setAnalysisStatus({
        kind: "error",
        category: "File Upload Failed",
        message: `Could not read "${file.name}". Existing specification content was preserved.`,
      });
    };
    reader.readAsText(file);
  };

  const handleLoadHistory = (entry: HistoryEntry) => {
    setActivePresetId("custom");
    setBaselineSpec(entry.baseline_spec);
    setProposedSpec(entry.proposed_spec);
    setBaselineFileInfo(`Loaded from history #${entry.id}`);
    setProposedFileInfo(`Loaded from history #${entry.id}`);
    setSelectedChangeIdx(0);
    setSelectedConsumerId(null);
    setExportStatus(null);
    setActiveTab("analyzer");
    if (entry.snapshot) {
      // Restore the exact stored historical snapshot without recalculating against current registry.
      setAnalysis(entry.snapshot);
      setAnalyzedSpecs({
        baseline: entry.baseline_spec,
        proposed: entry.proposed_spec,
      });
      setAnalysisStatus({
        kind: "success",
        message: `Loaded preserved snapshot #${entry.id} (${entry.api_title}) from ${new Date(
          entry.created_at
        ).toLocaleString()} without recalculation.`,
      });
    } else {
      void runAnalysis(entry.baseline_spec, entry.proposed_spec, explainWithAi, false);
    }
  };

  const handleExport = (kind: "html" | "md" | "json") => {
    if (!analysis) return;
    try {
      const filename =
        kind === "html"
          ? exportAsHtml(analysis)
          : kind === "md"
          ? exportAsMarkdown(analysis)
          : exportAsJson(analysis);
      setExportStatus({
        ok: true,
        message: `Exported ${filename} successfully.`,
      });
    } catch (err) {
      setExportStatus({
        ok: false,
        message: `Export failed: ${err instanceof Error ? err.message : "Unknown error"}`,
      });
    }
  };

  const changes = analysis?.report.input.changes ?? [];
  const scores = analysis?.report.risk.changes ?? [];
  const explanations = analysis?.report.explanations ?? [];

  const safeIdx = Math.min(selectedChangeIdx, Math.max(changes.length - 1, 0));
  const activeChange = changes[safeIdx];
  const activeScore = scores[safeIdx];
  const activeExplanation = explanations[safeIdx];
  const selectedConsumerName = activeChange?.impacts.find(
    (c) => c.consumer_id === selectedConsumerId
  )?.consumer_name;

  const releaseScore = analysis?.report.risk.release_score ?? 0;
  const gateMeta = gateBannerStyle(analysis?.gate ?? "SAFE_TO_SHIP");
  const GateIcon = gateMeta.icon;

  const baselineLineCount = baselineSpec ? baselineSpec.split(/\r?\n/).length : 0;
  const proposedLineCount = proposedSpec ? proposedSpec.split(/\r?\n/).length : 0;

  return (
    <div className="min-h-screen relative overflow-x-clip">
      {/* Background Grid & Subtle Ambient Lighting */}
      <div className="pointer-events-none fixed inset-0 bg-grid-pattern opacity-80" />
      <motion.div
        animate={{
          backgroundColor:
            releaseScore === 0
              ? "rgba(16, 185, 129, 0.1)"
              : releaseScore < 70
              ? "rgba(245, 158, 11, 0.1)"
              : "rgba(244, 63, 94, 0.12)",
        }}
        transition={{ duration: 0.6 }}
        className="pointer-events-none fixed -top-48 -left-32 w-[500px] h-[500px] rounded-full blur-[150px]"
      />
      <div className="pointer-events-none fixed -bottom-56 -right-32 w-[520px] h-[520px] rounded-full bg-cyan-500/10 blur-[150px]" />

      <ScoringGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
      <CursorTracker isDark={isDark} />

      <div className="relative z-10 max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 pb-24 sm:pt-5 space-y-5">
        {/* Header */}
        <header className="relative glass-panel rounded-2xl px-4 sm:px-5 py-4 pr-16 sm:pr-20 flex flex-wrap items-center justify-between gap-4">
          <ThemeBulb isDark={isDark} onToggle={() => setIsDark((d) => !d)} />
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-cyan-500/40 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5 text-cyan-600 dark:text-cyan-300" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-400">
                  API Change Impact Simulator
                </span>
                {health ? (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    ENGINE ONLINE · v{health.version}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono surface-elevated text-slate-500">
                    CONNECTING...
                  </span>
                )}
              </div>
              <h1 className="text-lg sm:text-2xl font-display font-bold text-slate-900 dark:text-white tracking-tight break-words">
                Release Safety &amp; Dependency Analyzer
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="px-3.5 py-2 rounded-xl surface-elevated text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-2 cursor-pointer hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            >
              <BookOpen className="w-3.5 h-3.5 text-cyan-500" />
              How It Works
            </button>

            <a
              href="/docs"
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 rounded-xl surface-elevated text-xs font-mono text-slate-700 dark:text-slate-200 flex items-center gap-2 hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            >
              <Terminal className="w-3.5 h-3.5 text-cyan-500" />
              API /docs
            </a>
          </div>
        </header>

        {/* Plain-English 3-Step Orientation Bar */}
        <div className="glass-panel rounded-2xl px-4 sm:px-5 py-3.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="flex items-start sm:items-center gap-3">
            <span className="w-6 h-6 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-700 dark:text-cyan-300 font-mono font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <span className="text-slate-700 dark:text-slate-300">
              <strong>Compare Specs:</strong> Paste or upload Baseline vs. Proposed OpenAPI JSON/YAML.
            </span>
          </div>
          <div className="flex items-start sm:items-center gap-3">
            <span className="w-6 h-6 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-mono font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <span className="text-slate-700 dark:text-slate-300">
              <strong>Inspect Blast Radius:</strong> Identify registered services with confirmed or potential downstream impacts.
            </span>
          </div>
          <div className="flex items-start sm:items-center gap-3">
            <span className="w-6 h-6 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-mono font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <span className="text-slate-700 dark:text-slate-300">
              <strong>Simulate &amp; Export:</strong> Test What-If rollbacks before release &amp; export audit reports.
            </span>
          </div>
        </div>

        {/* Animated Navigation Tabs */}
        <nav
          role="tablist"
          aria-label="Primary application sections"
          className="glass-panel rounded-2xl p-1.5 flex flex-wrap gap-1.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-3.5 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  active
                    ? "text-slate-900 dark:text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="active-tab-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-cyan-500/15 border border-cyan-500/40"
                  />
                )}
                <Icon
                  className={`w-4 h-4 relative z-10 shrink-0 ${
                    active ? "text-cyan-600 dark:text-cyan-300" : ""
                  }`}
                />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main View */}
        <AnimatePresence mode="wait">
          {activeTab === "analyzer" && (
            <motion.div
              key="analyzer"
              role="tabpanel"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="space-y-6"
            >
              {/* OpenAPI Input Workspace */}
              <div className="glass-panel rounded-2xl p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-400">
                      OpenAPI 3.0 / 3.1 Specification Diff Input
                    </span>
                    <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                      Baseline vs. Proposed Contract
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSpecEditor((s) => !s)}
                      className="px-3 py-2 rounded-xl surface-elevated text-xs font-mono text-slate-700 dark:text-slate-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                    >
                      {showSpecEditor ? "Collapse Editors" : "Expand Editors"}
                    </button>

                    <motion.button
                      type="button"
                      whileHover={{ scale: analyzing ? 1 : 1.02 }}
                      whileTap={{ scale: analyzing ? 1 : 0.98 }}
                      disabled={analyzing}
                      onClick={() =>
                        runAnalysis(baselineSpec, proposedSpec, explainWithAi, true)
                      }
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-semibold text-xs sm:text-sm flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                    >
                      {analyzing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      {analyzing ? "Analyzing Specification..." : "Analyze Release Impact"}
                    </motion.button>
                  </div>
                </div>

                {/* Optional AI Ordering Checkbox + Clear Technical Scope */}
                <div className="rounded-xl surface-elevated px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label
                    className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                    title="AI only reorders existing deterministic evidence. It does not calculate risk scores, classify API changes, or generate mitigation recommendations."
                  >
                    <input
                      type="checkbox"
                      checked={explainWithAi}
                      onChange={(e) => setExplainWithAi(e.target.checked)}
                      className="w-4 h-4 accent-cyan-500 rounded cursor-pointer"
                    />
                    <Wand2 className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                    <span>AI-Assisted Evidence Ordering (Optional)</span>
                  </label>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    AI only reorders existing deterministic evidence; it never calculates scores, classifies changes, or writes mitigations. Backend stays source of truth.
                  </p>
                </div>

                {/* Starter Specification Templates */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 mr-1">
                    Starter Specs:
                  </span>
                  {presets.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      disabled={analyzing}
                      onClick={() => applyPreset(p)}
                      title={p.description}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                        activePresetId === p.id
                          ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-700 dark:text-cyan-200"
                          : "surface-elevated text-slate-700 dark:text-slate-300 hover:border-cyan-500/35"
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>

                {showSpecEditor && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
                    {/* Baseline Editor */}
                    <div className="rounded-xl surface-elevated p-3.5 space-y-2 border-l-4 border-l-slate-400 dark:border-l-slate-500">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            htmlFor="baseline-spec-editor"
                            className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200"
                          >
                            BASELINE SPEC (OLD / CURRENT)
                          </label>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded surface-code text-slate-500 dark:text-slate-400">
                            {baselineLineCount} lines
                          </span>
                        </div>
                        <input
                          ref={baselineFileRef}
                          type="file"
                          accept=".json,.yaml,.yml"
                          className="hidden"
                          onChange={(e) => {
                            handleFileUpload(e.target.files?.[0], "baseline");
                            e.currentTarget.value = "";
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => baselineFileRef.current?.click()}
                          className="px-2.5 py-1 rounded-lg surface-code text-[11px] font-mono text-cyan-700 dark:text-cyan-300 flex items-center gap-1 cursor-pointer hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                        >
                          <Upload className="w-3 h-3" />
                          Upload JSON/YAML
                        </button>
                      </div>
                      {baselineFileInfo && (
                        <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                          {baselineFileInfo}
                        </div>
                      )}
                      <textarea
                        id="baseline-spec-editor"
                        value={baselineSpec}
                        onChange={(e) => {
                          setActivePresetId("custom");
                          setBaselineFileInfo(null);
                          setBaselineSpec(e.target.value);
                        }}
                        spellCheck={false}
                        rows={10}
                        className="w-full rounded-xl surface-code p-3.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 resize-y"
                      />
                    </div>

                    {/* Proposed Editor */}
                    <div className="rounded-xl surface-elevated p-3.5 space-y-2 border-l-4 border-l-cyan-500">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            htmlFor="proposed-spec-editor"
                            className="text-xs font-mono font-bold text-cyan-700 dark:text-cyan-300"
                          >
                            PROPOSED SPEC (NEW / CANDIDATE)
                          </label>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded surface-code text-slate-500 dark:text-slate-400">
                            {proposedLineCount} lines
                          </span>
                        </div>
                        <input
                          ref={proposedFileRef}
                          type="file"
                          accept=".json,.yaml,.yml"
                          className="hidden"
                          onChange={(e) => {
                            handleFileUpload(e.target.files?.[0], "proposed");
                            e.currentTarget.value = "";
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => proposedFileRef.current?.click()}
                          className="px-2.5 py-1 rounded-lg surface-code text-[11px] font-mono text-cyan-700 dark:text-cyan-300 flex items-center gap-1 cursor-pointer hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                        >
                          <Upload className="w-3 h-3" />
                          Upload JSON/YAML
                        </button>
                      </div>
                      {proposedFileInfo && (
                        <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                          {proposedFileInfo}
                        </div>
                      )}
                      <textarea
                        id="proposed-spec-editor"
                        value={proposedSpec}
                        onChange={(e) => {
                          setActivePresetId("custom");
                          setProposedFileInfo(null);
                          setProposedSpec(e.target.value);
                        }}
                        spellCheck={false}
                        rows={10}
                        className="w-full rounded-xl surface-code p-3.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 resize-y"
                      />
                    </div>
                  </div>
                )}

                {/* Unified Analysis Status Banner */}
                <div aria-live="polite">
                  {analysisStatus.kind === "analyzing" && (
                    <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/35 p-3 text-xs font-mono text-cyan-800 dark:text-cyan-200 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>
                        Analyzing baseline and proposed OpenAPI specifications...
                      </span>
                    </div>
                  )}

                  {analysisStatus.kind === "success" && (
                    <div className="space-y-2">
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs font-mono text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        <span>{analysisStatus.message}</span>
                      </div>

                      {explainWithAi && explanations.length > 0 && (
                        explanations.some((e) => e.source === "ai_ordered") ? (
                          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-2.5 text-xs font-mono text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                            <span>
                              AI ordering confirmed by backend (source: ai_ordered). Evidence order was provided by the configured model; scores and mitigations remain deterministic.
                            </span>
                          </div>
                        ) : (
                          <div className="rounded-xl surface-elevated p-2.5 text-xs font-mono text-slate-700 dark:text-slate-300 flex items-center gap-2">
                            <Info className="w-4 h-4 text-cyan-500 shrink-0" />
                            <span>
                              AI ordering requested, but the backend used deterministic template fallback (
                              {explanations[0]?.fallback_reason?.replace(/_/g, " ") || "model not configured"}).
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {analysisStatus.kind === "no_changes" && (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs font-mono text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                      <Info className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>{analysisStatus.message}</span>
                    </div>
                  )}

                  {analysisStatus.kind === "error" && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-3.5 text-xs font-mono text-rose-800 dark:text-rose-200 space-y-1"
                    >
                      <div className="font-bold flex items-center gap-2">
                        <AlertOctagon className="w-4 h-4 text-rose-500 shrink-0" />
                        <span>{analysisStatus.category}</span>
                      </div>
                      <p className="pl-6 break-words">{analysisStatus.message}</p>
                    </div>
                  )}
                </div>
              </div>

              {analysis && (
                <>
                  {/* Release Gate Verdict + Export Bar */}
                  <div
                    className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${gateMeta.classes}`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <GateIcon
                        className={`w-6 h-6 shrink-0 mt-0.5 ${gateMeta.iconColor}`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display font-bold text-lg">
                            {gateMeta.title}
                          </span>
                          <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-black/10 dark:bg-white/10 break-all">
                            {analysis.metadata.api_title} (
                            {analysis.metadata.baseline_version} →{" "}
                            {analysis.metadata.proposed_version})
                          </span>
                        </div>
                        <p className="text-sm opacity-90 mt-0.5">
                          {gateMeta.subtitle} Scanned{" "}
                          <strong>{analysis.metadata.endpoints_scanned}</strong>{" "}
                          endpoint(s) and found{" "}
                          <strong>{analysis.metadata.total_changes}</strong>{" "}
                          change(s).
                        </p>
                        {(analysis.metadata.analyzed_at ||
                          analysis.metadata.duration_ms !== undefined) && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono opacity-85">
                            {analysis.metadata.analyzed_at && (
                              <span>
                                Analyzed:{" "}
                                {new Date(
                                  analysis.metadata.analyzed_at
                                ).toLocaleString()}
                              </span>
                            )}
                            {analysis.metadata.duration_ms !== undefined && (
                              <span>
                                Processing time:{" "}
                                {analysis.metadata.duration_ms} ms
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleExport("html")}
                        className="px-3.5 py-2 rounded-xl surface-elevated text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                      >
                        <Code2 className="w-3.5 h-3.5 text-cyan-500" />
                        Export .HTML
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExport("md")}
                        className="px-3.5 py-2 rounded-xl surface-elevated text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                      >
                        <FileText className="w-3.5 h-3.5 text-cyan-500" />
                        Export .MD
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExport("json")}
                        className="px-3.5 py-2 rounded-xl surface-elevated text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer hover:border-cyan-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                      >
                        <Download className="w-3.5 h-3.5 text-cyan-500" />
                        Export .JSON
                      </button>
                    </div>
                  </div>

                  {exportStatus && (
                    <div
                      role={exportStatus.ok ? "status" : "alert"}
                      className={`rounded-xl px-4 py-2.5 text-xs font-mono border flex items-center justify-between gap-2 ${
                        exportStatus.ok
                          ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-800 dark:text-emerald-200"
                          : "bg-rose-500/15 border-rose-500/40 text-rose-800 dark:text-rose-200"
                      }`}
                    >
                      <span>{exportStatus.message}</span>
                      <button
                        type="button"
                        onClick={() => setExportStatus(null)}
                        className="underline text-[11px] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {/* Multi-Change Selector */}
                  {changes.length > 0 && (
                    <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-mono uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                          Detected Changes ({changes.length}) — Select One to Inspect Details
                        </span>
                        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          Release Score = max(change scores) · Overall: {releaseScore}/100
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {changes.map((chg, idx) => {
                          const cScore = scores[idx]?.score ?? 0;
                          const selected = idx === safeIdx;
                          const badgeColor =
                            cScore === 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : cScore < 70
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-rose-600 dark:text-rose-400";
                          return (
                            <button
                              type="button"
                              key={chg.change_id}
                              title={`${formatClassification(chg.classification)} · ${chg.rule_id} (${cScore}/100)`}
                              onClick={() => {
                                setSelectedChangeIdx(idx);
                                setSelectedConsumerId(null);
                              }}
                              className={`text-left rounded-xl p-3.5 border transition-all cursor-pointer flex flex-col justify-between gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                                selected
                                  ? "bg-cyan-500/12 border-cyan-500/50 ring-1 ring-cyan-500/30"
                                  : "surface-elevated hover:border-cyan-500/35"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-mono text-xs font-bold text-slate-900 dark:text-white break-all">
                                  {chg.endpoint}
                                </span>
                                <span
                                  className={`font-mono text-base font-bold shrink-0 ${badgeColor}`}
                                >
                                  {cScore}
                                </span>
                              </div>
                              <div className="text-xs text-slate-600 dark:text-slate-400 break-words">
                                {chg.kind.replace(/_/g, " ")}
                                {chg.field ? ` · ${chg.field}` : ""}
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono text-slate-500 dark:text-slate-400 pt-1">
                                <span>{chg.rule_id}</span>
                                <span>{formatClassification(chg.classification)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Risk Gauge + Dependency Blast Graph */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                    <div className="lg:col-span-5 xl:col-span-4">
                      <RiskGauge
                        score={
                          changes.length > 1 && activeScore
                            ? activeScore.score
                            : releaseScore
                        }
                        title={
                          changes.length > 1
                            ? "Selected Change Score"
                            : "Release Risk Index"
                        }
                        changeScore={activeScore}
                        classification={activeScore?.classification}
                        overallReleaseScore={releaseScore}
                        totalChangesCount={changes.length}
                      />
                    </div>
                    <div className="lg:col-span-7 xl:col-span-8">
                      <BlastGraph
                        change={activeChange}
                        consumers={consumers}
                        selectedConsumerId={selectedConsumerId}
                        onSelectConsumer={setSelectedConsumerId}
                        isDark={isDark}
                      />
                    </div>
                  </div>

                  {/* Evidence Statements */}
                  <EvidenceStream
                    explanation={activeExplanation}
                    highlightConsumerName={selectedConsumerName}
                  />

                  {/* Technical Audit JSON Toggle */}
                  <div className="glass-panel rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-300">
                        <FileJson className="w-4 h-4 text-cyan-500 shrink-0" />
                        <span>
                          Model {analysis.report.risk.model_version} · Base (0 Non-breaking / 30 Potentially breaking / 60 Breaking) · Direct +{analysis.report.risk.weights.confirmed_direct_each} (cap{" "}
                          {analysis.report.risk.weights.confirmed_direct_cap}) · Downstream impact: +{analysis.report.risk.weights.potential_downstream_each} per additional potential downstream consumer (cap{" "}
                          {analysis.report.risk.weights.potential_downstream_cap}).
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowJson((s) => !s)}
                        className="px-3 py-1.5 rounded-lg surface-elevated text-xs font-mono text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        {showJson ? "Hide Audit JSON" : "Inspect Audit JSON"}
                      </button>
                    </div>

                    <AnimatePresence>
                      {showJson && (
                        <motion.pre
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          className="rounded-xl surface-code p-4 text-xs font-mono text-slate-800 dark:text-cyan-200/90 overflow-x-auto max-h-96"
                        >
                          {JSON.stringify(analysis, null, 2)}
                        </motion.pre>
                      )}
                    </AnimatePresence>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {activeTab === "what-if" && (
            <motion.div
              key="what-if"
              role="tabpanel"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <WhatIfPanel
                baselineSpec={analyzedSpecs?.baseline ?? baselineSpec}
                proposedSpec={analyzedSpecs?.proposed ?? proposedSpec}
                currentAnalysis={analysis}
                hasPendingSpecEdits={Boolean(
                  analyzedSpecs &&
                    (analyzedSpecs.baseline !== baselineSpec ||
                      analyzedSpecs.proposed !== proposedSpec)
                )}
                onReanalyzeSpecs={() => {
                  setActiveTab("analyzer");
                  void runAnalysis(baselineSpec, proposedSpec, explainWithAi, false);
                }}
              />
            </motion.div>
          )}

          {activeTab === "registry" && (
            <motion.div
              key="registry"
              role="tabpanel"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <RegistryPanel
                consumers={consumers}
                onConsumersChange={(updated) => {
                  setConsumers(updated);
                  if (baselineSpec && proposedSpec) {
                    runAnalysis(baselineSpec, proposedSpec, explainWithAi, false);
                  }
                }}
              />
            </motion.div>
          )}

          {activeTab === "history" && (
            <motion.div
              key="history"
              role="tabpanel"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <HistoryAuditPanel
                history={history}
                loading={historyLoading}
                error={historyError}
                onRefreshHistory={refreshHistory}
                onHistoryChange={setHistory}
                onLoadHistoryEntry={handleLoadHistory}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Footer */}
        <footer className="text-center text-xs font-mono text-slate-500 dark:text-slate-400 py-3">
          Release Analysis Engine | OpenAPI 3.0/3.1 | Deployment Status: Not Yet Deployed
        </footer>
      </div>

      <ProjectChatbot
        activeTab={activeTab}
        analysis={analysis}
        consumersCount={consumers.length}
        aiConfigured={Boolean(health?.ai_configured)}
        onNavigateTab={setActiveTab}
      />
    </div>
  );
}
