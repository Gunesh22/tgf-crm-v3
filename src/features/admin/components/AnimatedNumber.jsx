import React, { useEffect, useRef, useState } from "react";

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

/**
 * Smoothly animates a numeric KPI value using requestAnimationFrame.
 * Respects prefers-reduced-motion and uses tabular-nums layout stability.
 */
export function AnimatedNumber({ value, duration = 450, format = (n) => Math.round(n) }) {
  const target = Number.isFinite(Number(value)) ? Number(value) : 0;
  const prefersReduced =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [display, setDisplay] = useState(() => (prefersReduced ? target : 0));
  const currentRef = useRef(prefersReduced ? target : 0);

  useEffect(() => {
    const from = currentRef.current;

    if (prefersReduced || from === target || duration <= 0) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    let rafId = null;
    const startTime = performance.now();

    const tick = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const next = from + (target - from) * easeOutCubic(progress);
      currentRef.current = next;
      setDisplay(next);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [target, duration]);

  return <span className="tabular-nums">{format(display)}</span>;
}
