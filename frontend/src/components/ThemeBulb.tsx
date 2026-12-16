import { motion, AnimatePresence } from "motion/react";
import { useState } from "react";

interface ThemeBulbProps {
  isDark: boolean;
  onToggle: () => void;
}

export function ThemeBulb({ isDark, onToggle }: ThemeBulbProps) {
  const [pullCount, setPullCount] = useState(0);
  const lit = !isDark;

  const handleClick = () => {
    setPullCount((c) => c + 1);
    onToggle();
  };

  return (
    <div className="absolute top-0 right-3 sm:right-5 z-20 flex flex-col items-center select-none">
      {/* Subtle Light Burst Ring on Click */}
      <AnimatePresence>
        <motion.div
          key={pullCount}
          initial={{ scale: 0.3, opacity: 0.75 }}
          animate={{ scale: 2.8, opacity: 0 }}
          transition={{ duration: 0.55, ease: "easeOut" }}
          className={`pointer-events-none absolute top-10 w-10 h-10 rounded-full ${
            lit ? "bg-amber-400/50" : "bg-cyan-400/40"
          }`}
        />
      </AnimatePresence>

      {/* Hanging Cord + Animated Bulb Button */}
      <motion.button
        key={`bulb-${pullCount}`}
        onClick={handleClick}
        initial={{ y: 0, rotate: 0 }}
        animate={
          pullCount > 0
            ? { y: [0, 12, -3, 0], rotate: [0, -7, 5, 0] }
            : { y: 0, rotate: 0 }
        }
        whileHover={{ y: 3, rotate: 3 }}
        whileTap={{ y: 10 }}
        transition={{ type: "spring", stiffness: 320, damping: 14 }}
        aria-label={isDark ? "Switch to bright mode" : "Switch to dark mode"}
        title={isDark ? "Pull bulb to turn lights on (Bright Mode)" : "Pull bulb to dim lights (Dark Mode)"}
        className="flex flex-col items-center cursor-pointer focus:outline-none group"
      >
        {/* Ceiling Anchor + Cord */}
        <div className="w-3 h-1.5 rounded-b-full bg-slate-500/70 dark:bg-slate-400/50" />
        <div className="w-[2px] h-5 bg-slate-400/80 dark:bg-slate-500/80 group-hover:h-6 transition-all" />

        {/* Glowing Bulb SVG */}
        <div className="relative flex items-center justify-center">
          <motion.div
            animate={{
              opacity: lit ? 0.85 : 0.25,
              scale: lit ? [1, 1.12, 1] : 1,
            }}
            transition={{
              duration: 2.2,
              repeat: lit ? Infinity : 0,
              ease: "easeInOut",
            }}
            className={`pointer-events-none absolute inset-0 rounded-full blur-md ${
              lit ? "bg-amber-400" : "bg-cyan-500/40"
            }`}
          />

          <svg
            width="36"
            height="42"
            viewBox="0 0 36 42"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="relative z-10 drop-shadow-md"
          >
            {/* Light Rays when Lit */}
            {lit && (
              <motion.g
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                stroke="#f59e0b"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <line x1="2" y1="22" x2="5.5" y2="22" />
                <line x1="30.5" y1="22" x2="34" y2="22" />
                <line x1="5.5" y1="12" x2="8" y2="14.5" />
                <line x1="30.5" y1="12" x2="28" y2="14.5" />
                <line x1="6" y1="31.5" x2="8.5" y2="29" />
                <line x1="30" y1="31.5" x2="27.5" y2="29" />
              </motion.g>
            )}

            {/* Screw Base (Top because hanging upside down) */}
            <rect x="13" y="2" width="10" height="4" rx="1.5" fill="#64748b" />
            <rect x="12" y="6" width="12" height="4.5" rx="1.5" fill="#94a3b8" />

            {/* Glass Globe */}
            <path
              d="M11 10.5C8.5 13 7 16.4 7 20.2C7 26.2 11.9 31 18 31C24.1 31 29 26.2 29 20.2C29 16.4 27.5 13 25 10.5H11Z"
              fill={lit ? "#fde047" : "#1e293b"}
              stroke={lit ? "#f59e0b" : "#475569"}
              strokeWidth="1.8"
            />

            {/* Filament */}
            <path
              d="M15 11V18.5C15 19.6 16.3 20.5 18 20.5C19.7 20.5 21 19.6 21 18.5V11"
              stroke={lit ? "#d97706" : "#64748b"}
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <circle
              cx="18"
              cy="20.5"
              r="2.2"
              fill={lit ? "#ffffff" : "#475569"}
            />
          </svg>
        </div>
      </motion.button>
    </div>
  );
}
