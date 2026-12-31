'use client';

import { useEffect, useState } from 'react';
import styles from './midnight.module.css';

import { midnightState } from './midnight-state';

const waves = (
  <span className={styles.art} aria-hidden="true">
    <svg viewBox="0 0 900 140" preserveAspectRatio="none" width="100%" height="100%" fill="none" stroke="#ccff5b" strokeWidth=".65">
      {Array.from({ length: 26 }, (_, i) => (
        <path key={i} strokeOpacity={.11 + i * .006}
          d={`M0 135 C240 ${135-i*4} 315 ${12+i*6} 510 ${60+i*2} S755 ${85-i*5} 925 ${16+i*1.6}`} />
      ))}
    </svg>
    {[[37,33],[57,62],[72,16],[87,29],[49,24],[80,51],[22,55],[62,40],[34,75],[55,12],[91,13],[67,27],[43,54],[76,37]].map(([x,y], i) => (
      <i key={x} style={{ left: x + '%', top: y + '%', animationDelay: -i * .73 + 's' }}>{i % 4 ? '·' : '✦'}</i>
    ))}
  </span>
);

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
    <>
      {waves}
      <button type="button" className={styles.clock} onClick={() => {
        setSnow(value => !value);
        setBurst(value => value + 1);
      }} title="Local midnight · Tap for a winter surprise" aria-pressed={snow}>
        <span aria-hidden className="text-brand">{snow ? '❄' : '✦'}</span>
        {!greeting && <span className="text-text-muted">2027<span className="sr-only"> local countdown </span></span>}
        <span role="timer" aria-live="off">{greeting ? label : (
          <>{label.slice(0, -2)}<span key={label} className={styles.seconds}>{label.slice(-2)}</span></>
        )}</span>
        {(greeting || burst > 0) && <span key={String(greeting) + burst} aria-hidden className={styles.burst}>
          {Array.from({ length: 12 }, (_, i) => <i key={i} style={{ rotate: i * 30 + 'deg' }} />)}
        </span>}
      </button>
    </>
  );
}
