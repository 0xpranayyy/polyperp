import type { Candle } from '@polyperp/shared';

/**
 * Polymarket Perps candles arrive in epoch milliseconds. Normalize their order
 * and discard malformed rows before Lightweight Charts receives them.
 */
export function normalizeChartCandles(rows: Candle[]): Candle[] {
  const byTime = new Map<number, Candle>();

  for (const row of rows) {
    const time = Number(row.time);
    const values = [row.open, row.high, row.low, row.close, row.volume].map(Number);
    const [open, high, low, close, volume] = values;
    if (!Number.isSafeInteger(time) || time <= 0) continue;
    if (values.some((value) => !Number.isFinite(value))) continue;
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0) continue;
    if (high < Math.max(open, low, close) || low > Math.min(open, high, close)) continue;

    byTime.set(time, { time, open, high, low, close, volume });
  }

  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

export type ChartDataStatus = 'loading' | 'ready' | 'empty' | 'error';

export interface ChartDataSnapshot {
  key: string;
  candles: Candle[];
  status: ChartDataStatus;
  error?: 'rate-limited' | 'unavailable';
}
