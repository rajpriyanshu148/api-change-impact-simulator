import { AnimatePresence, motion, useMotionValue, useSpring } from "motion/react";
import { useEffect, useState } from "react";

interface ClickRipple {
  id: number;
  x: number;
  y: number;
}

interface CursorTrackerProps {
  isDark: boolean;
}

export function CursorTracker({ isDark }: CursorTrackerProps) {
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [hoveringInteractive, setHoveringInteractive] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [ripples, setRipples] = useState<ClickRipple[]>([]);

  const rawX = useMotionValue(-200);
  const rawY = useMotionValue(-200);

  // Fast dot + trailing spring ring + soft wide spotlight
  const dotX = useSpring(rawX, { stiffness: 900, damping: 42, mass: 0.25 });
  const dotY = useSpring(rawY, { stiffness: 900, damping: 42, mass: 0.25 });

  const ringX = useSpring(rawX, { stiffness: 260, damping: 24, mass: 0.55 });
  const ringY = useSpring(rawY, { stiffness: 260, damping: 24, mass: 0.55 });

  const glowX = useSpring(rawX, { stiffness: 120, damping: 28, mass: 0.9 });
  const glowY = useSpring(rawY, { stiffness: 120, damping: 28, mass: 0.9 });

  useEffect(() => {
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!finePointer || reducedMotion) return;
    setEnabled(true);

    const onMove = (e: MouseEvent) => {
      rawX.set(e.clientX);
      rawY.set(e.clientY);
      setVisible(true);
      const target = e.target as HTMLElement | null;
      const interactive = Boolean(
        target?.closest("button, a, input, textarea, select, [role='button'], .cursor-pointer")
      );
      setHoveringInteractive(interactive);
    };

    const onDown = (e: MouseEvent) => {
      setPressed(true);
      const id = Date.now() + Math.random();
      setRipples((prev) => [...prev.slice(-4), { id, x: e.clientX, y: e.clientY }]);
      setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== id));
      }, 650);
    };

    const onUp = () => setPressed(false);
    const onLeave = () => setVisible(false);

    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("mousedown", onDown, { passive: true });
    window.addEventListener("mouseup", onUp, { passive: true });
    document.addEventListener("mouseleave", onLeave);

    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, [rawX, rawY]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[60] overflow-hidden"
    >
      {/* Wide ambient cursor spotlight */}
      <motion.div
        style={{
          x: glowX,
          y: glowY,
          translateX: "-50%",
          translateY: "-50%",
          opacity: visible ? 1 : 0,
          background: isDark
            ? "radial-gradient(circle, rgba(34,211,238,0.16) 0%, rgba(59,130,246,0.06) 45%, transparent 72%)"
            : "radial-gradient(circle, rgba(14,165,233,0.16) 0%, rgba(56,189,248,0.07) 45%, transparent 72%)",
        }}
        className="absolute w-[420px] h-[420px] rounded-full blur-[40px] transition-opacity duration-300"
      />

      {/* Trailing precision ring */}
      <motion.div
        style={{
          x: ringX,
          y: ringY,
          translateX: "-50%",
          translateY: "-50%",
        }}
        animate={{
          opacity: visible ? 1 : 0,
          scale: pressed ? 0.8 : hoveringInteractive ? 1.55 : 1,
        }}
        transition={{ type: "spring", stiffness: 360, damping: 24 }}
        className={`absolute w-8 h-8 rounded-full border-2 transition-colors duration-200 ${
          hoveringInteractive
            ? "border-cyan-400 bg-cyan-400/10 shadow-[0_0_16px_rgba(34,211,238,0.45)]"
            : isDark
            ? "border-cyan-400/55"
            : "border-sky-500/60"
        }`}
      />

      {/* Inner tracking dot */}
      <motion.div
        style={{
          x: dotX,
          y: dotY,
          translateX: "-50%",
          translateY: "-50%",
        }}
        animate={{
          opacity: visible ? 1 : 0,
          scale: pressed ? 1.5 : hoveringInteractive ? 0.55 : 1,
        }}
        transition={{ duration: 0.15 }}
        className={`absolute w-2 h-2 rounded-full ${
          hoveringInteractive
            ? "bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.8)]"
            : "bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.75)]"
        }`}
      />

      {/* Click shockwave ripples */}
      <AnimatePresence>
        {ripples.map((r) => (
          <motion.div
            key={r.id}
            initial={{ scale: 0.25, opacity: 0.75 }}
            animate={{ scale: 2.6, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55, ease: "easeOut" }}
            style={{
              left: r.x,
              top: r.y,
              translateX: "-50%",
              translateY: "-50%",
            }}
            className="absolute w-10 h-10 rounded-full border border-cyan-400/80"
          />
        ))}
      </AnimatePresence>
    </div>
  );
}
