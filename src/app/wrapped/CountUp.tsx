"use client";

import { useEffect, useState } from "react";

const reduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A number that counts up to its value (ease-out-expo), starting after `delay` ms so
 * it lands with the slide's staged reveal. Reduced motion: the final value, at once.
 * Screen readers always get the final value (the ticking digits are aria-hidden).
 */
export function CountUp({
  value,
  delay = 350,
  duration = 1300,
  commas = false,
}: {
  value: number;
  delay?: number;
  duration?: number;
  commas?: boolean;
}) {
  const fmt = (x: number) => (commas ? x.toLocaleString("en-US") : String(x));
  const [n, setN] = useState(value);

  useEffect(() => {
    if (reduced() || value <= 1) {
      setN(value);
      return;
    }
    setN(0);
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start) / duration));
      const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
      setN(Math.round(eased * value));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, delay, duration]);

  return (
    <>
      <span aria-hidden>{fmt(n)}</span>
      <span className="sr-only">{fmt(value)}</span>
    </>
  );
}
