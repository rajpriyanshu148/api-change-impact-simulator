import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type { AssistantAction, SpecAnalysisReport } from "../types";

type TabId = "analyzer" | "what-if" | "registry" | "history";

interface ChatMessage {
  id: string;
  role: "bot" | "user";
  text: string;
  source?: string;
  fallbackReason?: string | null;
  isError?: boolean;
  isNotice?: boolean;
  action?: AssistantAction | null;
}

interface ProjectChatbotProps {
  activeTab: TabId;
  analysis: SpecAnalysisReport | null;
  consumersCount: number;
  aiConfigured?: boolean;
  onNavigateTab: (tab: TabId) => void;
}

function formatFallbackAttribution(
  source?: string,
  fallbackReason?: string | null
): string {
  if (source === "ai") {
    return "Answered via OpenAI (grounded in backend context)";
  }
  switch (fallbackReason) {
    case "missing_credentials":
      return "Deterministic Fallback Active (AI not configured)";
    case "invalid_api_key":
      return "Deterministic Fallback Active (AI credentials rejected)";
    case "timeout":
      return "Deterministic Fallback Active (AI request timed out)";
    case "quota_exhausted":
      return "Deterministic Fallback Active (OpenAI credits exhausted)";
    case "rate_limited":
      return "Deterministic Fallback Active (AI rate limit reached)";
    case "network_error":
    case "service_error":
      return "Deterministic Fallback Active (AI service unavailable)";
    case "malformed_ai_response":
      return "Deterministic Fallback Active (malformed AI response)";
    default:
      return "Deterministic Fallback Active";
  }
}

function CuteMascotIcon({ size = 44 }: { size?: number }) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      animate={{ y: [0, -2.5, 0] }}
      transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
    >
      <defs>
        <linearGradient id="botBody" x1="10" y1="14" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22d3ee" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
        <linearGradient id="botScreen" x1="16" y1="24" x2="48" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
      </defs>

      <motion.g
        animate={{ rotate: [-3, 3, -3] }}
        transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
        style={{ originX: "32px", originY: "18px" }}
      >
        <line x1="32" y1="18" x2="32" y2="9" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
        <motion.circle
          cx="32"
          cy="7"
          r="4"
          fill="#fbbf24"
          animate={{ scale: [1, 1.18, 1], opacity: [0.85, 1, 0.85] }}
          transition={{ duration: 2, repeat: Infinity }}
        />
      </motion.g>

      <rect x="6" y="29" width="6" height="14" rx="3" fill="#0ea5e9" />
      <rect x="52" y="29" width="6" height="14" rx="3" fill="#0ea5e9" />

      <rect x="11" y="17" width="42" height="38" rx="16" fill="url(#botBody)" />
      <rect x="16" y="23" width="32" height="23" rx="10" fill="url(#botScreen)" />

      <motion.g
        animate={{ scaleY: [1, 1, 0.1, 1, 1] }}
        transition={{
          duration: 4.2,
          repeat: Infinity,
          times: [0, 0.46, 0.5, 0.54, 1],
        }}
        style={{ originY: "33px" }}
      >
        <circle cx="25" cy="33" r="3.3" fill="#38bdf8" />
        <circle cx="26" cy="32" r="1.1" fill="#ffffff" />
        <circle cx="39" cy="33" r="3.3" fill="#38bdf8" />
        <circle cx="40" cy="32" r="1.1" fill="#ffffff" />
      </motion.g>

      <circle cx="20.5" cy="38.5" r="2.2" fill="#fb7185" fillOpacity="0.65" />
      <circle cx="43.5" cy="38.5" r="2.2" fill="#fb7185" fillOpacity="0.65" />

      <path
        d="M27.5 39.5C29 41.8 35 41.8 36.5 39.5"
        stroke="#7dd3fc"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </motion.svg>
  );
}

function FormattedText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <span className="whitespace-pre-line break-words">
      {parts.map((part, idx) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={idx} className="font-semibold text-slate-950 dark:text-white">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code
              key={idx}
              className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-mono text-[11px]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </span>
  );
}

const DEFAULT_SUGGESTIONS = [
  "Explain my current risk score",
  "Suggest mitigation steps",
  "Explain direct & downstream impact",
  "Which storage & BFS library is used?",
];

const INITIAL_WELCOME: ChatMessage = {
  id: "welcome",
  role: "bot",
  source: "knowledge_engine",
  text: "Hi! I'm **ImpactBot**, your guide to the **API Change Impact Simulator**. Ask about detected changes, consumer impacts, risk breakdowns, or mitigation guidance.",
};

export function ProjectChatbot({
  activeTab,
  analysis,
  consumersCount,
  aiConfigured = false,
  onNavigateTab,
}: ProjectChatbotProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>(DEFAULT_SUGGESTIONS);
  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_WELCOME]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const contextEpochRef = useRef(1);

  const analysisKey = useMemo(
    () =>
      JSON.stringify([
        analysis?.metadata.api_title ?? "",
        analysis?.metadata.analyzed_at ?? "",
        analysis?.report.risk.release_score ?? null,
        analysis?.metadata.total_changes ?? 0,
        consumersCount,
      ]),
    [analysis, consumersCount]
  );
  const prevAnalysisKeyRef = useRef(analysisKey);

  // Prevent stale conversation history from bleeding across distinct analyses.
  useEffect(() => {
    if (prevAnalysisKeyRef.current !== analysisKey) {
      prevAnalysisKeyRef.current = analysisKey;
      setMessages((prev) => {
        if (prev.length <= 1) {
          contextEpochRef.current = prev.length;
          return prev;
        }
        const label = analysis
          ? `Context updated: **${analysis.metadata.api_title}** (${analysis.report.risk.release_score}/100, ${analysis.metadata.total_changes} change(s)).`
          : "Context updated: no release analysis loaded.";
        const next: ChatMessage[] = [
          ...prev,
          {
            id: `ctx-${Date.now()}`,
            role: "bot",
            isNotice: true,
            text: label,
          },
        ];
        contextEpochRef.current = next.length;
        return next;
      });
    }
  }, [analysisKey, analysis]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, thinking, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const resetConversation = () => {
    if (thinking) return;
    setMessages([{ ...INITIAL_WELCOME, id: `welcome-${Date.now()}` }]);
    contextEpochRef.current = 1;
    setSuggestions(DEFAULT_SUGGESTIONS);
    setInputError(null);
  };

  const sendQuestion = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setInputError("Please enter a question for ImpactBot.");
      return;
    }
    if (thinking) return;

    setInputError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setThinking(true);

    try {
      const scoreById = new Map(
        (analysis?.report.risk.changes ?? []).map((s) => [s.change_id, s])
      );
      const expById = new Map(
        (analysis?.report.explanations ?? []).map((e) => [e.change_id, e])
      );
      const changeSummary = (analysis?.report.input.changes ?? []).map((ch) => {
        const sc = scoreById.get(ch.change_id);
        const exp = expById.get(ch.change_id);
        const mitigations = (exp?.statements ?? [])
          .filter((s) => s.evidence_id.endsWith(":mitigation"))
          .map((s) => s.text);
        return {
          endpoint: ch.endpoint,
          field: ch.field,
          rule_id: ch.rule_id,
          classification: ch.classification,
          score: sc?.score ?? 0,
          base_points: sc?.base_points ?? 0,
          direct_points: sc?.direct_points ?? 0,
          downstream_points: sc?.downstream_points ?? 0,
          affected_consumers: ch.impacts
            .filter((i) => i.status !== "no_confirmed_impact")
            .map((i) => `${i.consumer_name} (${i.status})`),
          mitigations,
        };
      });

      const recentHistory = messages
        .slice(contextEpochRef.current)
        .filter((m) => !m.isNotice && !m.isError)
        .slice(-6)
        .map((m) => ({
          role: m.role,
          text: m.text,
        }));

      const thinkingDelayMs = 1200 + Math.floor(Math.random() * 1100);
      const [res] = await Promise.all([
        api.askAssistant(
          trimmed,
          activeTab,
          {
            api_title: analysis?.metadata.api_title,
            release_score: analysis?.report.risk.release_score,
            gate: analysis?.gate,
            total_changes: analysis?.metadata.total_changes,
            consumers_count: consumersCount,
            changes: changeSummary,
          },
          recentHistory
        ),
        new Promise((resolve) => setTimeout(resolve, thinkingDelayMs)),
      ]);
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: "bot",
          text: res.reply,
          source: res.source,
          fallbackReason: res.fallback_reason,
          action: res.action,
        },
      ]);
      if (res.suggestions.length) {
        setSuggestions(res.suggestions);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Assistant request failed";
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: "bot",
          isError: true,
          text: `Could not reach the assistant endpoint (\`/api/assistant\`): ${reason}. Check that the FastAPI backend is running and try again.`,
        },
      ]);
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="fixed bottom-4 right-3 sm:bottom-5 sm:right-5 z-50 flex flex-col items-end gap-3 max-w-[calc(100vw-1.5rem)]">
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="ImpactBot Assistant"
            initial={{ opacity: 0, y: 16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            className="glass-panel rounded-2xl w-[370px] max-w-[calc(100vw-1.5rem)] h-[490px] max-h-[76vh] flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Chat Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-gradient-to-r from-cyan-500/10 to-blue-600/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <CuteMascotIcon size={34} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      ImpactBot
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      Guide
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {aiConfigured
                      ? "OpenAI enabled · backend source of truth"
                      : "Deterministic fallback active (no AI key)"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={resetConversation}
                  disabled={thinking}
                  className="p-1.5 rounded-lg surface-elevated text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                  aria-label="Reset conversation"
                  title="Clear conversation"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg surface-elevated text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                  aria-label="Close ImpactBot chat"
                  title="Close chat (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-4 space-y-3 text-xs leading-relaxed"
            >
              {messages.map((m) => (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex flex-col ${
                    m.isNotice
                      ? "items-center"
                      : m.role === "user"
                      ? "items-end"
                      : "items-start"
                  }`}
                >
                  {m.isNotice ? (
                    <div className="text-[11px] font-mono text-cyan-700 dark:text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 rounded-lg px-3 py-1.5 text-center">
                      <FormattedText text={m.text} />
                    </div>
                  ) : (
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 ${
                        m.role === "user"
                          ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white rounded-br-sm"
                          : m.isError
                          ? "bg-rose-500/15 border border-rose-500/35 text-rose-800 dark:text-rose-200 rounded-bl-sm"
                          : "surface-elevated text-slate-700 dark:text-slate-200 rounded-bl-sm"
                      }`}
                    >
                      {m.role === "user" ? m.text : <FormattedText text={m.text} />}
                    </div>
                  )}

                  {m.role === "bot" && m.source && !m.isError && !m.isNotice && (
                    <span className="mt-1 px-1 text-[10px] font-mono text-slate-400 dark:text-slate-500">
                      {formatFallbackAttribution(m.source, m.fallbackReason)}
                    </span>
                  )}

                  {m.action && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(m.action!.tab)}
                      className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                    >
                      <span>{m.action.label}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </motion.div>
              ))}

              {thinking && (
                <div
                  aria-label="ImpactBot is thinking"
                  className="flex items-center gap-1.5 px-3 py-2 rounded-2xl surface-elevated w-fit"
                >
                  {[0, 1, 2].map((dot) => (
                    <motion.span
                      key={dot}
                      className="w-1.5 h-1.5 rounded-full bg-cyan-500"
                      animate={{ y: [0, -4, 0] }}
                      transition={{
                        duration: 0.6,
                        repeat: Infinity,
                        delay: dot * 0.14,
                      }}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Quick Prompt Chips */}
            <div className="px-3 py-2 border-t border-slate-200/70 dark:border-slate-800/80 flex gap-1.5 overflow-x-auto">
              {suggestions.map((q) => (
                <button
                  type="button"
                  key={q}
                  onClick={() => sendQuestion(q)}
                  disabled={thinking}
                  className="shrink-0 px-2.5 py-1 rounded-full surface-elevated hover:border-cyan-500/50 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Input Validation & Form */}
            <div className="border-t border-slate-200 dark:border-slate-800">
              {inputError && (
                <div
                  role="alert"
                  className="px-3 pt-2 text-[11px] font-mono text-rose-600 dark:text-rose-400"
                >
                  {inputError}
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendQuestion(input);
                }}
                className="p-3 flex items-center gap-2"
              >
                <input
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    if (inputError) setInputError(null);
                  }}
                  placeholder="Ask ImpactBot about this analysis..."
                  aria-label="Ask ImpactBot a question"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl surface-code text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || thinking}
                  className="p-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                  aria-label="Send message"
                  title="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Launcher */}
      <div className="flex items-center gap-2.5">
        {!open && (
          <motion.button
            type="button"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            whileHover={{ scale: 1.03 }}
            onClick={() => setOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-panel text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-500" />
            <span>Need help? Ask ImpactBot</span>
          </motion.button>
        )}

        <motion.button
          type="button"
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.95 }}
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? "Close ImpactBot assistant" : "Open ImpactBot assistant"}
          title="Open ImpactBot project assistant"
          className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full glass-panel flex items-center justify-center shadow-[0_12px_35px_rgba(14,165,233,0.3)] border-cyan-500/45 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        >
          <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-950 animate-pulse" />
          <CuteMascotIcon size={42} />
        </motion.button>
      </div>
    </div>
  );
}
