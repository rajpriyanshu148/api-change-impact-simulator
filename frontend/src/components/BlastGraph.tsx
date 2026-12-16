import { motion } from "motion/react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cpu,
  GitBranch,
  Globe,
  Smartphone,
} from "lucide-react";
import {
  formatClassification,
  type Change,
  type ConsumerImpact,
  type ImpactStatus,
  type RegisteredConsumer,
} from "../types";

interface BlastGraphProps {
  change?: Change;
  consumers?: RegisteredConsumer[];
  selectedConsumerId: string | null;
  onSelectConsumer: (id: string | null) => void;
  isDark: boolean;
}

function statusMeta(status: ImpactStatus) {
  switch (status) {
    case "confirmed_direct":
      return {
        label: "Confirmed Direct Impact",
        shortLabel: "confirmed direct impact",
        stroke: "#f43f5e",
        bg: "bg-rose-500/10 border-rose-500/35 text-rose-800 dark:text-rose-200",
        pill: "bg-rose-500/20 text-rose-700 dark:text-rose-300",
        icon: AlertTriangle,
        pulse: true,
      };
    case "potential_downstream":
      return {
        label: "Potential Downstream Impact",
        shortLabel: "potential downstream impact",
        stroke: "#f59e0b",
        bg: "bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200",
        pill: "bg-amber-500/20 text-amber-700 dark:text-amber-300",
        icon: GitBranch,
        pulse: true,
      };
    case "potential_direct":
      return {
        label: "Potential Direct Impact",
        shortLabel: "potential direct impact",
        stroke: "#0ea5e9",
        bg: "bg-sky-500/10 border-sky-500/35 text-sky-800 dark:text-sky-200",
        pill: "bg-sky-500/20 text-sky-700 dark:text-sky-300",
        icon: Activity,
        pulse: false,
      };
    default:
      return {
        label: "No Confirmed Impact",
        shortLabel: "no confirmed impact",
        stroke: "#10b981",
        bg: "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200",
        pill: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
        icon: CheckCircle2,
        pulse: false,
      };
  }
}

function consumerIcon(id: string) {
  const lower = id.toLowerCase();
  if (lower.includes("mobile")) return Smartphone;
  if (lower.includes("web") || lower.includes("portal")) return Globe;
  if (lower.includes("report") || lower.includes("analytics")) return BarChart3;
  return Cpu;
}

function renderConsumerCardName(name: string) {
  const match = name.match(/^(.*?)\s*(\([^)]+\))$/);
  if (!match) return name;
  return (
    <>
      <span>{match[1]}</span>{" "}
      <span className="inline-block whitespace-nowrap">{match[2]}</span>
    </>
  );
}

/** Wrap a label cleanly across at most two balanced lines without awkward connector breaks. */
function wrapLabel(text: string, maxChars = 26): [string, string | null] {
  if (text.length <= maxChars) return [text, null];

  // Prefer splitting cleanly before a parenthetical suffix like "Mobile App (iOS / Android)"
  const parenIdx = text.indexOf(" (");
  if (parenIdx > 0) {
    const head = text.slice(0, parenIdx).trim();
    const tail = text.slice(parenIdx + 1).trim();
    if (head.length <= maxChars && tail.length <= maxChars) {
      return [head, tail];
    }
  }

  const words = text.split(/\s+/);
  if (words.length > 1) {
    let bestSplit = -1;
    let bestScore = Infinity;
    const connectors = new Set(["&", "and", "or", "/", "of", "for", "to"]);
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(" ");
      const l2 = words.slice(i).join(" ");
      if (l1.length <= maxChars && l2.length <= maxChars) {
        const trailingConnector = connectors.has(words[i - 1].toLowerCase()) ? 24 : 0;
        const leadingConnector = connectors.has(words[i].toLowerCase()) ? 24 : 0;
        const splitsParens =
          (l1.match(/\(/g)?.length ?? 0) > (l1.match(/\)/g)?.length ?? 0) ? 60 : 0;
        const shortHeadPenalty = l1.length < 8 ? 6 : 0;
        const shortTailPenalty = l2.length < 5 ? 18 : 0;
        const balance = Math.abs(l1.length - l2.length);
        const score =
          balance +
          trailingConnector +
          leadingConnector +
          splitsParens +
          shortHeadPenalty +
          shortTailPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestSplit = i;
        }
      }
    }
    if (bestSplit !== -1) {
      return [
        words.slice(0, bestSplit).join(" "),
        words.slice(bestSplit).join(" "),
      ];
    }
  }

  let line1 = "";
  let idx = 0;
  while (idx < words.length) {
    const candidate = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (candidate.length <= maxChars) {
      line1 = candidate;
      idx++;
    } else {
      break;
    }
  }
  if (!line1) {
    const part2 = text.slice(maxChars - 1);
    return [
      text.slice(0, maxChars - 1) + "…",
      part2.length > maxChars ? part2.slice(0, maxChars - 1) + "…" : part2,
    ];
  }
  const rest = words.slice(idx).join(" ");
  if (!rest) return [line1, null];
  const line2 = rest.length > maxChars ? `${rest.slice(0, maxChars - 1)}…` : rest;
  return [line1, line2];
}

export function BlastGraph({
  change,
  consumers = [],
  selectedConsumerId,
  onSelectConsumer,
  isDark,
}: BlastGraphProps) {
  if (!change) {
    return (
      <div className="glass-panel rounded-2xl p-6 flex flex-col items-center justify-center min-h-[360px] text-center h-full">
        <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-4">
          <CheckCircle2 className="w-7 h-7 text-emerald-500" />
        </div>
        <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
          Zero Contract Changes Detected
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mt-1">
          All scanned endpoints and schemas match the baseline specification. No registered consumers have confirmed impact.
        </p>
      </div>
    );
  }

  const directImpacts = change.impacts.filter(
    (i) => i.status !== "potential_downstream"
  );
  const downstreamImpacts = change.impacts.filter(
    (i) => i.status === "potential_downstream"
  );

  const nodeFill = isDark ? "#0f172a" : "#ffffff";
  const nodeSelectedFill = isDark ? "#1e293b" : "#f1f5f9";
  const textPrimary = isDark ? "#f8fafc" : "#0f172a";
  const textMuted = isDark ? "#94a3b8" : "#475569";

  const renderEdge = (
    key: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    active: boolean,
    dashed = false
  ) => {
    const midX = (x1 + x2) / 2;
    const d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
    return (
      <g key={key}>
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeOpacity={active ? 0.55 : 0.25}
          strokeWidth={active ? 2.2 : 1.5}
          strokeDasharray={dashed ? "6 5" : undefined}
        />
        {active && (
          <motion.path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={2.5}
            strokeDasharray="10 42"
            initial={{ strokeDashoffset: 0 }}
            animate={{ strokeDashoffset: -104 }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "linear" }}
          />
        )}
      </g>
    );
  };

  // Column X layout on 1160px canvas so edges never cross over node text:
  // Endpoint: [20..185], Delta: [225..390], Direct: [465..750], Downstream: [835..1120]
  const maxTierCount = Math.max(directImpacts.length, downstreamImpacts.length, 1);
  const svgHeight = Math.max(320, maxTierCount * 114 + 48);
  const centerY = svgHeight / 2;

  const directNodes = directImpacts.map((impact, idx) => {
    const count = Math.max(directImpacts.length, 1);
    const spacing = (svgHeight - 40) / (count + 1);
    return { impact, left: 465, right: 750, centerX: 607.5, y: 20 + spacing * (idx + 1) };
  });

  const downstreamNodes = downstreamImpacts.map((impact, idx) => {
    const count = Math.max(downstreamImpacts.length, 1);
    const spacing = (svgHeight - 40) / (count + 1);
    return { impact, left: 835, right: 1120, centerX: 977.5, y: 20 + spacing * (idx + 1) };
  });

  const directNodeById = new Map(directNodes.map((n) => [n.impact.consumer_id, n]));
  const consumerMetaById = new Map(consumers.map((c) => [c.consumer_id, c]));

  const [epLine1, epLine2] = wrapLabel(change.endpoint, 19);
  const [deltaLine1, deltaLine2] = wrapLabel(change.field || change.kind.replace(/_/g, " "), 18);

  return (
    <div className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-col justify-between relative overflow-hidden h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-400">
            Consumer Blast-Radius Topology
          </span>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mt-0.5 flex flex-wrap items-center gap-2 break-words">
            <span>{change.endpoint}</span>
            {change.field && (
              <code className="text-xs px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300">
                {change.field}
              </code>
            )}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
          <span className="px-2.5 py-1 rounded-lg surface-elevated">
            {change.rule_id}
          </span>
          <span className="px-2.5 py-1 rounded-lg surface-elevated">
            {change.kind.replace(/_/g, " ")}
          </span>
        </div>
      </div>

      {change.impacts.length === 0 ? (
        <div className="rounded-xl surface-code p-8 text-center text-sm text-slate-600 dark:text-slate-400">
          No consumers in the Consumer Registry subscribe to{" "}
          <code className="font-mono text-cyan-600 dark:text-cyan-300">
            {change.endpoint}
          </code>
          . Add a subscription in the <strong>Consumer Registry</strong> tab to trace direct and downstream impacts here.
        </div>
      ) : (
        <>
          <div className="relative w-full overflow-x-auto rounded-xl surface-code p-3">
            <svg
              viewBox={`0 0 1160 ${svgHeight}`}
              className="w-full min-w-[720px] h-auto"
              role="img"
              aria-label={`Dependency topology for ${change.endpoint}`}
            >
              {/* Endpoint -> Delta */}
              {renderEdge("ep-chg", 185, centerY, 225, centerY, "#0ea5e9", true)}

              {/* Delta -> Direct Consumers */}
              {directNodes.map(({ impact, left, y }) => {
                const meta = statusMeta(impact.status);
                return renderEdge(
                  `chg-${impact.consumer_id}`,
                  390,
                  centerY,
                  left,
                  y,
                  meta.stroke,
                  meta.pulse
                );
              })}

              {/* Upstream -> Downstream edges */}
              {downstreamNodes.map(({ impact, left, y }) => {
                const meta = statusMeta(impact.status);
                const reg = consumerMetaById.get(impact.consumer_id);
                const upstreamDirect = reg?.depends_on
                  .map((u) => directNodeById.get(u))
                  .find(Boolean);
                const fallbackDirect =
                  directNodes.find((n) => n.impact.status === "confirmed_direct") ??
                  directNodes[0];
                const source = upstreamDirect ?? fallbackDirect;
                const sx = source ? source.right : 390;
                const sy = source ? source.y : centerY;
                return renderEdge(
                  `down-${impact.consumer_id}`,
                  sx,
                  sy,
                  left,
                  y,
                  meta.stroke,
                  true,
                  true
                );
              })}

              {/* Endpoint Node (165x74) */}
              <g transform={`translate(20, ${centerY - 37})`}>
                <title>{`OpenAPI Endpoint: ${change.endpoint}`}</title>
                <rect
                  width="165"
                  height="74"
                  rx="12"
                  fill={nodeFill}
                  stroke="#0ea5e9"
                  strokeOpacity="0.6"
                  strokeWidth="1.5"
                />
                <text
                  x="82.5"
                  y="23"
                  textAnchor="middle"
                  fill={textMuted}
                  fontSize="9"
                  fontFamily="JetBrains Mono"
                >
                  OPENAPI ENDPOINT
                </text>
                <text
                  x="82.5"
                  y={epLine2 ? 41 : 47}
                  textAnchor="middle"
                  fill={textPrimary}
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="Space Grotesk"
                >
                  {epLine1}
                </text>
                {epLine2 && (
                  <text
                    x="82.5"
                    y="56"
                    textAnchor="middle"
                    fill={textPrimary}
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="Space Grotesk"
                  >
                    {epLine2}
                  </text>
                )}
              </g>

              {/* Change Delta Node (165x82) */}
              <g transform={`translate(225, ${centerY - 41})`}>
                <title>{`${change.kind.replace(/_/g, " ")} (${formatClassification(change.classification)})`}</title>
                <motion.rect
                  width="165"
                  height="82"
                  rx="14"
                  fill={nodeFill}
                  stroke={
                    change.classification === "breaking"
                      ? "#f43f5e"
                      : change.classification === "potentially_breaking"
                      ? "#f59e0b"
                      : "#10b981"
                  }
                  strokeWidth="2"
                  animate={{ strokeOpacity: [0.6, 1, 0.6] }}
                  transition={{ duration: 2.4, repeat: Infinity }}
                />
                <text
                  x="82.5"
                  y="21"
                  textAnchor="middle"
                  fill={textMuted}
                  fontSize="9"
                  fontFamily="JetBrains Mono"
                >
                  API DELTA
                </text>
                <text
                  x="82.5"
                  y={deltaLine2 ? 38 : 44}
                  textAnchor="middle"
                  fill={textPrimary}
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="JetBrains Mono"
                >
                  {deltaLine1}
                </text>
                {deltaLine2 && (
                  <text
                    x="82.5"
                    y="52"
                    textAnchor="middle"
                    fill={textPrimary}
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono"
                  >
                    {deltaLine2}
                  </text>
                )}
                <text
                  x="82.5"
                  y="69"
                  textAnchor="middle"
                  fill={textMuted}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono"
                >
                  {formatClassification(change.classification)}
                </text>
              </g>

              {/* Direct Consumer Nodes (285x82) */}
              {directNodes.map(({ impact, left, y }) => {
                const meta = statusMeta(impact.status);
                const selected = selectedConsumerId === impact.consumer_id;
                const [line1, line2] = wrapLabel(impact.consumer_name, 25);
                return (
                  <g
                    key={impact.consumer_id}
                    transform={`translate(${left}, ${y - 41})`}
                    onClick={() =>
                      onSelectConsumer(selected ? null : impact.consumer_id)
                    }
                    className="cursor-pointer"
                    role="button"
                    tabIndex={0}
                    aria-label={`${impact.consumer_name}: ${meta.label}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectConsumer(selected ? null : impact.consumer_id);
                      }
                    }}
                  >
                    <title>{`${impact.consumer_name} (#${impact.consumer_id}) — ${meta.label}`}</title>
                    {meta.pulse && (
                      <motion.rect
                        x="-4"
                        y="-4"
                        width="293"
                        height="90"
                        rx="14"
                        fill="none"
                        stroke={meta.stroke}
                        strokeWidth="1.5"
                        animate={{ opacity: [0.55, 0.1, 0.55] }}
                        transition={{ duration: 2.2, repeat: Infinity }}
                      />
                    )}
                    <rect
                      width="285"
                      height="82"
                      rx="12"
                      fill={selected ? nodeSelectedFill : nodeFill}
                      stroke={meta.stroke}
                      strokeWidth={selected ? 2.5 : 1.5}
                    />
                    <text
                      x="142.5"
                      y={line2 ? 27 : 35}
                      textAnchor="middle"
                      fill={textPrimary}
                      fontSize="12"
                      fontWeight="600"
                    >
                      {line1}
                    </text>
                    {line2 && (
                      <text
                        x="142.5"
                        y="44"
                        textAnchor="middle"
                        fill={textPrimary}
                        fontSize="12"
                        fontWeight="600"
                      >
                        {line2}
                      </text>
                    )}
                    <text
                      x="142.5"
                      y="64"
                      textAnchor="middle"
                      fill={meta.stroke}
                      fontSize="10"
                      fontFamily="JetBrains Mono"
                    >
                      {meta.shortLabel}
                    </text>
                  </g>
                );
              })}

              {/* Downstream Consumer Nodes (285x82) */}
              {downstreamNodes.map(({ impact, left, y }) => {
                const meta = statusMeta(impact.status);
                const selected = selectedConsumerId === impact.consumer_id;
                const [line1, line2] = wrapLabel(impact.consumer_name, 25);
                return (
                  <g
                    key={impact.consumer_id}
                    transform={`translate(${left}, ${y - 41})`}
                    onClick={() =>
                      onSelectConsumer(selected ? null : impact.consumer_id)
                    }
                    className="cursor-pointer"
                    role="button"
                    tabIndex={0}
                    aria-label={`${impact.consumer_name}: ${meta.label}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectConsumer(selected ? null : impact.consumer_id);
                      }
                    }}
                  >
                    <title>{`${impact.consumer_name} (#${impact.consumer_id}) — ${meta.label}`}</title>
                    <motion.rect
                      x="-4"
                      y="-4"
                      width="293"
                      height="90"
                      rx="14"
                      fill="none"
                      stroke={meta.stroke}
                      strokeWidth="1.5"
                      strokeDasharray="4 3"
                      animate={{ opacity: [0.65, 0.15, 0.65] }}
                      transition={{ duration: 2, repeat: Infinity }}
                    />
                    <rect
                      width="285"
                      height="82"
                      rx="12"
                      fill={selected ? nodeSelectedFill : nodeFill}
                      stroke={meta.stroke}
                      strokeWidth={selected ? 2.5 : 1.5}
                    />
                    <text
                      x="142.5"
                      y={line2 ? 27 : 35}
                      textAnchor="middle"
                      fill={textPrimary}
                      fontSize="12"
                      fontWeight="600"
                    >
                      {line1}
                    </text>
                    {line2 && (
                      <text
                        x="142.5"
                        y="44"
                        textAnchor="middle"
                        fill={textPrimary}
                        fontSize="12"
                        fontWeight="600"
                      >
                        {line2}
                      </text>
                    )}
                    <text
                      x="142.5"
                      y="64"
                      textAnchor="middle"
                      fill={meta.stroke}
                      fontSize="10"
                      fontFamily="JetBrains Mono"
                    >
                      {meta.shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 mt-4">
            {change.impacts.map((impact: ConsumerImpact) => {
              const meta = statusMeta(impact.status);
              const Icon = consumerIcon(impact.consumer_id);
              const StatusIcon = meta.icon;
              const isSelected = selectedConsumerId === impact.consumer_id;
              return (
                <motion.button
                  key={`${impact.consumer_id}-${impact.status}`}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={() =>
                    onSelectConsumer(isSelected ? null : impact.consumer_id)
                  }
                  title={`${impact.consumer_name} (#${impact.consumer_id}) — ${meta.label}. Click to highlight related evidence statements.`}
                  className={`text-left rounded-xl p-3.5 border transition-all cursor-pointer h-full flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${meta.bg} ${
                    isSelected ? "ring-2 ring-cyan-500/80" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <Icon className="w-4 h-4 shrink-0 mt-0.5 opacity-85" />
                      <span className="font-semibold text-sm leading-snug break-words">
                        {renderConsumerCardName(impact.consumer_name)}
                      </span>
                    </div>
                    <StatusIcon className="w-4 h-4 shrink-0 mt-0.5" />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono">
                    <span className={`px-2 py-0.5 rounded-md ${meta.pill}`}>
                      {meta.label}
                    </span>
                    <span className="opacity-75">#{impact.consumer_id}</span>
                  </div>
                </motion.button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
