import { describe, expect, it } from 'vitest';
import { normalizeChartCandles } from './chart-data';

const candle = (time: number, close = 10) => ({
  time,
  open: close - 1,
  high: close + 2,
  low: close - 2,
  close,
  volume: 5,
});

describe('normalizeChartCandles', () => {
  it('sorts bars chronologically and keeps the latest duplicate timestamp', () => {
    expect(normalizeChartCandles([candle(2_000, 11), candle(1_000), candle(2_000, 12)]))
      .toEqual([candle(1_000), candle(2_000, 12)]);
  });

  it('drops malformed OHLCV rows and preserves valid exchange data', () => {
    const valid = candle(1_700_000_000_000, 80_000);
    const invalidHigh = { ...candle(1_700_000_060_000), high: 1 };
    const invalidTime = candle(Number.NaN);
    const invalidVolume = { ...candle(1_700_000_120_000), volume: -1 };

    expect(normalizeChartCandles([invalidHigh, valid, invalidTime, invalidVolume])).toEqual([valid]);
  });

  it('returns an empty list when the market-data response has no valid candles', () => {
    expect(normalizeChartCandles([])).toEqual([]);
    expect(normalizeChartCandles([candle(0), candle(1_700_000_000_000, Number.NaN)])).toEqual([]);
  });
});
