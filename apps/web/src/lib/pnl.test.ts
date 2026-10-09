import { describe, expect, it } from 'vitest';
import { parsePnlPoints, summarizePnl } from './pnl';

describe('realized PnL history', () => {
  it('parses API decimal strings, drops bad rows, de-duplicates and sorts', () => {
    const pts = parsePnlPoints([
      { timestamp: 3000, pnl: '-4.25' },
      { timestamp: 1000, pnl: '10.50' },
      { timestamp: 2000, pnl: 'NaN' },
      { timestamp: 1000, pnl: '10.50' },
    ]);
    expect(pts).toEqual([{ timestamp: 1000, pnl: 10.5 }, { timestamp: 3000, pnl: -4.25 }]);
  });

  it('sums per-bucket realized PnL into a running total (points are not cumulative)', () => {
    const s = summarizePnl(parsePnlPoints([
      { timestamp: 1, pnl: '100.50' }, { timestamp: 2, pnl: '-40' }, { timestamp: 3, pnl: '0' }, { timestamp: 4, pnl: '15' },
    ]));
    expect(s.total).toBeCloseTo(75.5);
    expect(s.cumulative.map((c) => c.value)).toEqual([100.5, 60.5, 60.5, 75.5]);
    expect(s.best).toEqual({ timestamp: 1, pnl: 100.5 });
    expect(s.worst).toEqual({ timestamp: 2, pnl: -40 });
    expect(s.winning).toBe(2);
    expect(s.losing).toBe(1);
    expect(s.winRate).toBeCloseTo(2 / 3);
  });

  it('handles an empty range without inventing numbers', () => {
    const s = summarizePnl([]);
    expect(s.total).toBe(0);
    expect(s.best).toBeNull();
    expect(s.worst).toBeNull();
    expect(s.winRate).toBeNull();
  });
});
