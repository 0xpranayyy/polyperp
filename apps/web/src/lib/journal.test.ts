import { describe, expect, it } from 'vitest';
import type { Fill } from '@polyperp/shared';
import { closedTrades, journalStats, parseTags } from './journal';

const fill = (over: Partial<Fill>): Fill => ({
  id: 'f', tradeId: 't', orderId: 'o', userId: 'u', marketId: '6', side: 'sell', price: 100, size: 1,
  fee: 0.1, totalFee: 0.1, isMaker: false, timestamp: '2026-10-01T00:00:00Z', pnl: 0, previousSize: 0, ...over,
});

describe('trade journal', () => {
  it('keeps only fills that reduce a position, net of all fees', () => {
    const trades = closedTrades([
      fill({ id: 'open', side: 'buy', previousSize: 0, pnl: 0 }),
      fill({ id: 'closeLong', side: 'sell', previousSize: 1, pnl: 10, totalFee: 0.5 }),
      fill({ id: 'closeShort', side: 'buy', previousSize: -2, pnl: -4, fee: 0.2, totalFee: undefined, timestamp: '2026-10-02T00:00:00Z' }),
      fill({ id: 'add', side: 'sell', previousSize: -1, pnl: 0 }),
    ]);
    expect(trades.map((t) => t.id)).toEqual(['closeShort', 'closeLong']);
    expect(trades[1]).toMatchObject({ closedSide: 'long', netPnl: 9.5 });
    expect(trades[0]).toMatchObject({ closedSide: 'short', netPnl: -4.2 });
  });

  it('carries the entry price the venue reports for the closed position', () => {
    const [withEntry] = closedTrades([fill({ id: 'a', previousSize: 1, pnl: 10, previousEntryPrice: 90 })]);
    expect(withEntry).toMatchObject({ entryPrice: 90, price: 100, size: 1 });
    const [withoutEntry] = closedTrades([fill({ id: 'b', previousSize: 1, pnl: 10 })]);
    expect(withoutEntry.entryPrice).toBeNull();
  });

  it('computes win rate, averages, profit factor and buckets', () => {
    const trades = closedTrades([
      fill({ id: 'a', previousSize: 1, pnl: 30, totalFee: 0, marketId: '6' }),
      fill({ id: 'b', previousSize: 1, pnl: 10, totalFee: 0, marketId: '7' }),
      fill({ id: 'c', previousSize: 1, pnl: -20, totalFee: 0, marketId: '6' }),
    ]);
    const s = journalStats(trades, { a: { note: '', tags: ['breakout'], updatedAt: 1 }, c: { note: 'late', tags: ['breakout', 'mistake'], updatedAt: 1 } });
    expect(s).toMatchObject({ trades: 3, wins: 2, losses: 1, net: 20, avgWin: 20, avgLoss: -20, profitFactor: 2 });
    expect(s.winRate).toBeCloseTo(2 / 3);
    expect(s.best?.id).toBe('a');
    expect(s.worst?.id).toBe('c');
    expect(s.byMarket.map((b) => [b.key, b.net])).toEqual([['6', 10], ['7', 10]]);
    expect(s.byTag.find((b) => b.key === 'breakout')).toMatchObject({ trades: 2, net: 10, wins: 1 });
  });

  it('has no ratios without data', () => {
    expect(journalStats([])).toMatchObject({ winRate: null, profitFactor: null, expectancy: null, best: null });
  });

  it('normalizes tags', () => {
    expect(parseTags('Breakout, #news  , news, late entry')).toEqual(['breakout', 'news', 'late-entry']);
  });
});
