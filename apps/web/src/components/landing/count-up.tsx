'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Count-up that animates once when scrolled into view, then updates in place
 * without restarting from zero (avoids flicker on live market ticks).
 */
export function CountUp({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  duration = 1200,
  placeholder = '—',
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  duration?: number;
  placeholder?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState<number | null>(null);
  const [started, setStarted] = useState(false);
  const animatedRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setStarted(true);
      },
      { threshold: 0.35 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!started || !Number.isFinite(value)) return;

    if (animatedRef.current) {
      setDisplay(value);
      return;
    }

    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    const from = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(from + (value - from) * eased);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        animatedRef.current = true;
        setDisplay(value);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [started, value, duration]);

  const ready = display != null && Number.isFinite(display);

  return (
    <span ref={ref} className="tabular-nums">
      {ready ? (
        <>
          {prefix}
          {display!.toFixed(decimals)}
          {suffix}
        </>
      ) : (
        placeholder
      )}
    </span>
  );
}
