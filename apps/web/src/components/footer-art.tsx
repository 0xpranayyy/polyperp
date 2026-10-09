/**
 * Decorative footer artwork: drifting waves and a scrolling candlestick band.
 * Purely ornamental — the candles come from a fixed seed, carry no prices or
 * labels, and are hidden from assistive tech, so they can never be mistaken
 * for market data. All motion stops under prefers-reduced-motion.
 */

/** Deterministic PRNG so server and client render identical SVG (no hydration drift). */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One set is wider than the widest footer container (1400px), so a 2-set track never shows a gap.
const CANDLE_COUNT = 100;
const CANDLE_STEP = 16;
const BAND_W = CANDLE_COUNT * CANDLE_STEP;
const BAND_H = 120;

type Candle = { o: number; c: number; h: number; l: number };

function makeCandles(): Candle[] {
  const rand = mulberry32(0x50e5);
  const closes: number[] = [];
  let p = 0;
  for (let i = 0; i < CANDLE_COUNT; i++) {
    p += (rand() - 0.48) * 9 + Math.sin(i / 7) * 2.2;
    closes.push(p);
  }
  // Remove net drift so the last close meets the first open and the loop is seamless.
  const drift = closes[CANDLE_COUNT - 1] / CANDLE_COUNT;
  const detrended = closes.map((c, i) => c - drift * (i + 1));
  const min = Math.min(0, ...detrended);
  const max = Math.max(0, ...detrended);
  const scale = (v: number) => 18 + ((max - v) / (max - min || 1)) * (BAND_H - 36);
  let open = 0;
  return detrended.map((close) => {
    const wick = 2 + rand() * 7;
    const c = { o: scale(open), c: scale(close), h: scale(Math.max(open, close)) - wick, l: scale(Math.min(open, close)) + wick };
    open = close;
    return c;
  });
}

const CANDLES = makeCandles();
const TREND = CANDLES.map((k, i) => `${i === 0 ? 'M' : 'L'}${(i * CANDLE_STEP + CANDLE_STEP / 2).toFixed(1)} ${k.c.toFixed(1)}`).join(' ');

function CandleSet({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      {CANDLES.map((k, i) => {
        const up = k.c <= k.o; // SVG y grows downward
        const cx = i * CANDLE_STEP + CANDLE_STEP / 2;
        const top = Math.min(k.o, k.c);
        const body = Math.max(1.5, Math.abs(k.o - k.c));
        return (
          <g key={i} className={up ? 'footer-candle--up' : 'footer-candle--down'}>
            <line x1={cx} x2={cx} y1={k.h} y2={k.l} strokeWidth="1" />
            <rect x={cx - 4} y={top} width="8" height={body} rx="1.5" />
          </g>
        );
      })}
      <path d={TREND} fill="none" stroke="url(#footer-trend)" strokeWidth="1.5" strokeLinejoin="round" />
    </g>
  );
}

export function FooterCandles({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={className}>
      {/* Two identical sets at 200% width; the track slides by exactly one set per loop. */}
      <svg
        viewBox={`0 0 ${BAND_W * 2} ${BAND_H}`}
        width={BAND_W * 2}
        height={BAND_H}
        className="footer-candles-track absolute bottom-0 left-0 block max-w-none"
      >
        <defs>
          <linearGradient id="footer-trend" x1="0" x2="1">
            <stop offset="0" stopColor="#C9FF33" stopOpacity="0.35" />
            <stop offset="0.5" stopColor="#C9FF33" stopOpacity="0.9" />
            <stop offset="1" stopColor="#C9FF33" stopOpacity="0.35" />
          </linearGradient>
        </defs>
        <CandleSet x={0} />
        <CandleSet x={BAND_W} />
      </svg>
    </div>
  );
}

/** One wave period repeated so a −50% translate loops seamlessly. */
function wavePath(width: number, period: number, amp: number, mid: number) {
  let d = `M0 ${mid}`;
  for (let x = 0; x < width; x += period) {
    d += ` C${x + period / 4} ${mid - amp} ${x + period / 4} ${mid - amp} ${x + period / 2} ${mid}`;
    d += ` C${x + (3 * period) / 4} ${mid + amp} ${x + (3 * period) / 4} ${mid + amp} ${x + period} ${mid}`;
  }
  return `${d} L${width} 120 L0 120 Z`;
}

const WAVES = [
  { d: wavePath(2880, 480, 14, 54), cls: 'footer-wave footer-wave--a', fill: 'url(#footer-wave-lime)' },
  { d: wavePath(2880, 360, 10, 64), cls: 'footer-wave footer-wave--b', fill: 'url(#footer-wave-violet)' },
  { d: wavePath(2880, 720, 18, 72), cls: 'footer-wave footer-wave--c', fill: 'url(#footer-wave-deep)' },
];

export function FooterWaves({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={className}>
      <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className="h-full w-full overflow-visible">
        <defs>
          <linearGradient id="footer-wave-lime" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#C9FF33" stopOpacity="0.22" />
            <stop offset="1" stopColor="#C9FF33" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="footer-wave-violet" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#8b7bff" stopOpacity="0.18" />
            <stop offset="1" stopColor="#8b7bff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="footer-wave-deep" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.06" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {WAVES.map((w) => (
          <path key={w.cls} d={w.d} fill={w.fill} className={w.cls} />
        ))}
      </svg>
    </div>
  );
}
