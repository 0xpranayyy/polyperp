/**
 * Pure chart math: moving averages, Bollinger Bands and order-book depth.
 * Indicator points start only once enough candles exist (no padded values).
 */
export interface Point { time: number; value: number }
export interface Bar { time: number; close: number }

export function sma(bars: Bar[], period: number): Point[] {
  if (!(period >= 1)) return [];
  const out: Point[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) out.push({ time: bars[i].time, value: sum / period });
  }
  return out;
}

/** EMA seeded with the SMA of the first `period` closes. */
export function ema(bars: Bar[], period: number): Point[] {
  if (!(period >= 1) || bars.length < period) return [];
  const k = 2 / (period + 1);
  let prev = bars.slice(0, period).reduce((s, b) => s + b.close, 0) / period;
  const out: Point[] = [{ time: bars[period - 1].time, value: prev }];
  for (let i = period; i < bars.length; i++) {
    prev = bars[i].close * k + prev * (1 - k);
    out.push({ time: bars[i].time, value: prev });
  }
  return out;
}

/** Bollinger Bands: SMA ± `mult` population standard deviations. */
export function bollinger(bars: Bar[], period = 20, mult = 2): { upper: Point[]; middle: Point[]; lower: Point[] } {
  const middle = sma(bars, period);
  const upper: Point[] = [];
  const lower: Point[] = [];
  middle.forEach((m, j) => {
    const window = bars.slice(j, j + period);
    const sd = Math.sqrt(window.reduce((s, b) => s + (b.close - m.value) ** 2, 0) / period);
    upper.push({ time: m.time, value: m.value + mult * sd });
    lower.push({ time: m.time, value: m.value - mult * sd });
  });
  return { upper, middle, lower };
}

export interface DepthPoint { price: number; total: number }

/**
 * Cumulative depth from the touch outward. Bids are returned from the best bid
 * down, asks from the best ask up; `total` is the size available up to and
 * including that price.
 */
export function depthCurve(levels: { price: number; size: number }[], side: 'bid' | 'ask'): DepthPoint[] {
  const sorted = [...levels].filter((l) => l.size > 0 && l.price > 0).sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
  let total = 0;
  return sorted.map((l) => ({ price: l.price, total: (total += l.size) }));
}

/** Nearest bar time to `t` (drawings are anchored to bars so they survive interval changes). */
export function snapTime(times: number[], t: number): number | null {
  if (times.length === 0) return null;
  let best = times[0];
  for (const x of times) if (Math.abs(x - t) < Math.abs(best - t)) best = x;
  return best;
}
