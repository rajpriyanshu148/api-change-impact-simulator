import { motion, useSpring, useTransform } from "motion/react";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { useEffect, useState } from "react";
import { formatClassification, type ChangeScore, type Classification } from "../types";

interface RiskGaugeProps {
  score: number;
  changeScore?: ChangeScore;
  classification?: Classification;
  title?: string;
  overallReleaseScore?: number;
  totalChangesCount?: number;
}

export function getRiskTheme(score: number) {
  if (score === 0) {
    return {
      zone: "safe" as const,
      label: "SAFE TO SHIP",
      color: "#10b981",
      glow: "rgba(16, 185, 129, 0.25)",
      badgeBg:
        "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35",
      text: "text-emerald-600 dark:text-emerald-400",
      icon: CheckCircle2,
    };
  }
  if (score < 70) {
    return {
      zone: "review" as const,
      label: "REVIEW REQUIRED",
      color: "#f59e0b",
      glow: "rgba(245, 158, 11, 0.25)",
      badgeBg:
        "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35",
      text: "text-amber-600 dark:text-amber-400",
      icon: AlertTriangle,
    };
  }
  return {
    zone: "block" as const,
    label: "BLOCK RELEASE",
    color: "#f43f5e",
    glow: "rgba(244, 63, 94, 0.28)",
    badgeBg:
      "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35",
    text: "text-rose-600 dark:text-rose-400",
    icon: AlertOctagon,
  };
}

export function RiskGauge({
  score,
  changeScore,
  classification,
  title = "Release Risk Index",
  overallReleaseScore,
  totalChangesCount,
}: RiskGaugeProps) {
  const theme = getRiskTheme(score);
  const ThemeIcon = theme.icon;
  const spring = useSpring(score, { stiffness: 80, damping: 18, mass: 0.85 });
  const [displayScore, setDisplayScore] = useState(score);

  useEffect(() => {
    spring.set(score);
  }, [score, spring]);

  useEffect(() => {
    const unsub = spring.on("change", (latest) => {
      setDisplayScore(Math.round(latest));
    });
    return unsub;
  }, [spring]);

  const radius = 84;
  const outerTrackRadius = 96;
  const circumference = 2 * Math.PI * radius;
  const arcLength = (240 / 360) * circumference;
  const dashOffset = useTransform(spring, [0, 100], [arcLength, 0]);

  const basePct = changeScore ? Math.min(changeScore.base_points, 100) : 0;
  const directPct = changeScore
    ? Math.min(changeScore.direct_points, 100 - basePct)
    : 0;
  const downstreamPct = changeScore
    ? Math.min(changeScore.downstream_points, 100 - basePct - directPct)
    : 0;

  // Threshold angles along the 240° gauge arc (150° = 0, 390° = 100)
  const angleFor = (val: number) => ((150 + (val / 100) * 240) * Math.PI) / 180;
  const cutoff70 = angleFor(70);
  const cutoff0 = angleFor(0);
  const cutoff100 = angleFor(100);

  const labelCoord = (val: number, r = 112) => {
    const a = angleFor(val);
    return { x: 110 + r * Math.cos(a), y: 110 + r * Math.sin(a) };
  };

  return (
    <div className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-col justify-between relative overflow-hidden h-full">
      <motion.div
        animate={{ backgroundColor: theme.glow }}
        transition={{ duration: 0.5 }}
        className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-52 h-52 rounded-full blur-[90px] opacity-35"
      />

      <div className="flex flex-wrap items-start justify-between gap-2 relative z-10">
        <div className="min-w-0">
          <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
            {title}
          </span>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mt-0.5 break-words">
            {classification
              ? formatClassification(classification)
              : "No contract changes"}
          </h3>
        </div>
        <motion.span
          key={theme.label}
          initial={{ scale: 0.94, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-semibold border shrink-0 ${theme.badgeBg}`}
        >
          <ThemeIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{theme.label}</span>
        </motion.span>
      </div>

      {overallReleaseScore !== undefined &&
        totalChangesCount !== undefined &&
        totalChangesCount > 1 && (
          <div className="mt-2 relative z-10 text-[11px] font-mono px-2.5 py-1 rounded-lg surface-elevated text-slate-700 dark:text-slate-300 flex items-center justify-between gap-2">
            <span>Overall release risk (max of {totalChangesCount} changes)</span>
            <strong className="text-slate-900 dark:text-white">
              {overallReleaseScore}/100
            </strong>
          </div>
        )}

      {/* Radial Gauge with explicit non-color threshold ticks & labels */}
      <div className="relative flex items-center justify-center my-4">
        <svg
          viewBox="0 0 220 200"
          className="w-56 h-48 overflow-visible"
          role="img"
          aria-label={`${title}: ${score} out of 100 (${theme.label})`}
        >
          <defs>
            <filter id="gauge-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Outer segmented threshold guide ring (0–69 dashed vs 70–100 solid) */}
          <circle
            cx="110"
            cy="110"
            r={outerTrackRadius}
            fill="none"
            className="stroke-slate-300 dark:stroke-slate-700"
            strokeWidth="2.5"
            strokeDasharray={`${(168 / 360) * (2 * Math.PI * outerTrackRadius)} ${2 * Math.PI * outerTrackRadius}`}
            transform="rotate(150 110 110)"
          />
          <circle
            cx="110"
            cy="110"
            r={outerTrackRadius}
            fill="none"
            className="stroke-slate-500 dark:stroke-slate-400"
            strokeWidth="3.5"
            strokeDasharray={`${(72 / 360) * (2 * Math.PI * outerTrackRadius)} ${2 * Math.PI * outerTrackRadius}`}
            transform="rotate(318 110 110)"
          />

          {/* Main track */}
          <circle
            cx="110"
            cy="110"
            r={radius}
            fill="none"
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            transform="rotate(150 110 110)"
          />

          {/* Active score arc */}
          <motion.circle
            cx="110"
            cy="110"
            r={radius}
            fill="none"
            stroke={theme.color}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            style={{ strokeDashoffset: dashOffset }}
            transform="rotate(150 110 110)"
            filter="url(#gauge-glow)"
          />

          {/* Cutoff boundary markers at 0, 70, and 100 */}
          {[cutoff0, cutoff70, cutoff100].map((angle, i) => (
            <line
              key={i}
              x1={110 + (radius - 13) * Math.cos(angle)}
              y1={110 + (radius - 13) * Math.sin(angle)}
              x2={110 + (outerTrackRadius + 4) * Math.cos(angle)}
              y2={110 + (outerTrackRadius + 4) * Math.sin(angle)}
              className="stroke-slate-700 dark:stroke-slate-200"
              strokeWidth={i === 1 ? "2.4" : "1.8"}
              strokeLinecap="round"
            />
          ))}

          {/* Numeric threshold labels around the gauge */}
          <text
            x={labelCoord(0, 113).x}
            y={labelCoord(0, 113).y + 4}
            textAnchor="middle"
            className="fill-slate-600 dark:fill-slate-300"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="JetBrains Mono"
          >
            0
          </text>
          <text
            x={labelCoord(35, 113).x}
            y={labelCoord(35, 113).y}
            textAnchor="middle"
            className="fill-slate-500 dark:fill-slate-400"
            fontSize="8.5"
            fontFamily="JetBrains Mono"
          >
            1–69
          </text>
          <text
            x={labelCoord(70, 114).x}
            y={labelCoord(70, 114).y + 2}
            textAnchor="middle"
            className="fill-slate-700 dark:fill-slate-200"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="JetBrains Mono"
          >
            70
          </text>
          <text
            x={labelCoord(100, 114).x}
            y={labelCoord(100, 114).y + 4}
            textAnchor="middle"
            className="fill-slate-600 dark:fill-slate-300"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="JetBrains Mono"
          >
            100
          </text>
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center pt-4">
          <span
            className={`text-5xl font-display font-bold tracking-tight ${theme.text}`}
          >
            {displayScore}
          </span>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1">
            / 100 MAX CAP
          </span>
        </div>
      </div>

      {/* Explicit 3-Threshold Zone Strip (icon + text + active border/marker, non-color accessible) */}
      <div
        className="grid grid-cols-3 gap-1.5 mb-3 relative z-10 text-[10px] font-mono"
        aria-label="Release gate thresholds"
      >
        <div
          className={`rounded-lg px-2 py-1.5 border text-center transition-all ${
            theme.zone === "safe"
              ? "border-slate-900 dark:border-white bg-emerald-500/15 font-bold text-slate-900 dark:text-white ring-1 ring-emerald-500/50"
              : "surface-elevated text-slate-500 dark:text-slate-400 opacity-80"
          }`}
        >
          <div className="flex items-center justify-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
            <span>0</span>
          </div>
          <div className="mt-0.5">Safe{theme.zone === "safe" ? " (Active)" : ""}</div>
        </div>
        <div
          className={`rounded-lg px-2 py-1.5 border text-center transition-all ${
            theme.zone === "review"
              ? "border-slate-900 dark:border-white bg-amber-500/15 font-bold text-slate-900 dark:text-white ring-1 ring-amber-500/50"
              : "surface-elevated text-slate-500 dark:text-slate-400 opacity-80"
          }`}
        >
          <div className="flex items-center justify-center gap-1">
            <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
            <span>1–69</span>
          </div>
          <div className="mt-0.5">Review{theme.zone === "review" ? " (Active)" : ""}</div>
        </div>
        <div
          className={`rounded-lg px-2 py-1.5 border text-center transition-all ${
            theme.zone === "block"
              ? "border-slate-900 dark:border-white bg-rose-500/15 font-bold text-slate-900 dark:text-white ring-1 ring-rose-500/50"
              : "surface-elevated text-slate-500 dark:text-slate-400 opacity-80"
          }`}
        >
          <div className="flex items-center justify-center gap-1">
            <AlertOctagon className="w-3 h-3 text-rose-500 shrink-0" />
            <span>70–100</span>
          </div>
          <div className="mt-0.5">Block{theme.zone === "block" ? " (Active)" : ""}</div>
        </div>
      </div>

      <div className="space-y-3 relative z-10">
        {changeScore ? (
          <>
            <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800/90 overflow-hidden flex border border-slate-300/60 dark:border-slate-700/50">
              <motion.div
                animate={{ width: `${basePct}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
                className="h-full bg-cyan-500"
                title={`Base risk: +${changeScore.base_points} pts (0 Non-breaking, 30 Potentially breaking, 60 Breaking)`}
              />
              <motion.div
                animate={{ width: `${directPct}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
                className="h-full bg-rose-500"
                title={`Direct consumer impact: +${changeScore.direct_points} pts (+25 per confirmed direct impact, cap 40)`}
              />
              <motion.div
                animate={{ width: `${downstreamPct}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
                className="h-full bg-amber-500"
                title={`Downstream impact: +5 per additional potential downstream consumer (cap 15). Current change: +${changeScore.downstream_points} pts.`}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div
                className="rounded-lg surface-elevated px-2.5 py-2"
                title="Base risk: 0 Non-breaking, 30 Potentially breaking, 60 Breaking."
              >
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                  <span className="w-2 h-2 rounded-full bg-cyan-500 shrink-0" />
                  <span>Base</span>
                </div>
                <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                  +{changeScore.base_points} pts
                </div>
              </div>
              <div
                className="rounded-lg surface-elevated px-2.5 py-2"
                title="Direct consumer impact: +25 per confirmed direct impact (cap 40; potential direct impact adds 0)."
              >
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                  <span>Direct</span>
                </div>
                <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                  +{changeScore.direct_points} pts
                </div>
              </div>
              <div
                className="rounded-lg surface-elevated px-2.5 py-2"
                title="Downstream impact: +5 per additional potential downstream consumer (cap 15)."
              >
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                  <span>Downstream</span>
                </div>
                <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                  +{changeScore.downstream_points} pts
                </div>
              </div>
            </div>

            {changeScore.uncapped_score > changeScore.score && (
              <div className="text-[11px] font-mono text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-1.5 flex items-center justify-between gap-2">
                <span>Raw uncapped risk</span>
                <span>
                  {changeScore.uncapped_score} → capped at {changeScore.score}
                </span>
              </div>
            )}
          </>
        ) : (
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 text-center py-2">
            No contract changes detected; release score is 0.
          </div>
        )}

        {/* Explicit deterministic scoring explanation */}
        <div className="rounded-xl surface-code p-3 text-[11px] text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
          <div className="flex items-start gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
            <Info className="w-3.5 h-3.5 text-cyan-500 shrink-0 mt-0.5" />
            <span>
              This score is a deterministic risk indicator, not a statistical probability of failure.
            </span>
          </div>
          <ul className="space-y-0.5 pl-5 list-disc text-slate-600 dark:text-slate-400">
            <li>
              <strong>Base risk:</strong> 0 Non-breaking, 30 Potentially breaking, 60 Breaking.
            </li>
            <li>
              <strong>Direct consumer impact:</strong> +25 per confirmed direct impact (cap 40; potential direct impact adds 0).
            </li>
            <li>
              <strong>Downstream impact:</strong> +5 per additional potential downstream consumer (cap 15).
            </li>
            <li>
              <strong>Release score &amp; gates:</strong> Maximum individual change score (cap 100); 0 = Safe to Ship, 1–69 = Review Required, 70–100 = Block Release.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
