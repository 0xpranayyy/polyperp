'use client';

import { useEffect, useState } from 'react';
import styles from './midnight.module.css';

import { midnightState } from './midnight-state';

export function Midnight({ logo = false }: { logo?: boolean }) {
  const [label, setLabel] = useState<string | null>(null);
  const [snow, setSnow] = useState(false);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      clearTimeout(timer);
      if (document.hidden) return;
      const now = new Date();
      const state = midnightState(now);
      setLabel(logo && state ? 'spark' : state);
      if (!state) return;
      const end = new Date(2027, 0, 3).getTime();
      const delay = logo || state === 'Happy New Year' ? end - now.getTime() : 1000 - now.getMilliseconds();
      timer = setTimeout(tick, delay);
    }
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', tick); };
  }, [logo]);
  if (!label) return null;
  if (logo) return <span aria-hidden className={styles.spark}>✦</span>;
  const greeting = label === 'Happy New Year';
  return (
    <button type="button" className={styles.clock} onClick={() => {
      setSnow(value => !value);
      setBurst(value => value + 1);
    }} title="Local midnight · Tap for a winter surprise" aria-pressed={snow}>
      <span aria-hidden className="text-brand">{snow ? '❄' : '✦'}</span>
      {!greeting && <span className="text-text-muted">2027<span className="sr-only"> local countdown </span></span>}
      <span role="timer" aria-live="off">{label}</span>
      {(greeting || burst > 0) && <span key={String(greeting) + burst} aria-hidden className={styles.burst}>
        {Array.from({ length: 12 }, (_, i) => <i key={i} style={{ rotate: i * 30 + 'deg' }} />)}
      </span>}
    </button>
  );
}
