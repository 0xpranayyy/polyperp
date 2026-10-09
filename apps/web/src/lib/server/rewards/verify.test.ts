import { describe, expect, it } from 'vitest';
import { compareToTape, verifyAgainstTape, type ClaimedFill } from './verify';

const fill = (over: Partial<ClaimedFill> = {}): ClaimedFill => ({
  tradeId: '1', instrumentId: 1, side: 'buy', price: 100.5, quantity: 2, timestamp: 1_000_000, isMaker: false, ...over,
});
const tape = { tradeId: '1', price: 100.5, quantity: 2, timestamp: 1_000_500 };

describe('compareToTape', () => {
  it('matches equal values within the timestamp tolerance', () => {
    expect(compareToTape(fill(), tape)).toEqual({ status: 'match' });
    expect(compareToTape(fill({ quantity: -2 }), tape)).toEqual({ status: 'match' });
  });

  it('names the field that differs', () => {
    expect(compareToTape(fill(), undefined)).toMatchObject({ reason: 'trade_not_found' });
    expect(compareToTape(fill({ price: 100.51 }), tape)).toMatchObject({ reason: 'price_mismatch' });
    expect(compareToTape(fill({ quantity: 2.0001 }), tape)).toMatchObject({ reason: 'quantity_mismatch' });
    expect(compareToTape(fill({ timestamp: 1_010_000 }), tape)).toMatchObject({ reason: 'timestamp_mismatch' });
  });
});

describe('verifyAgainstTape', () => {
  it('groups nearby fills into one tape query per instrument', async () => {
    const calls: [number, number, number][] = [];
    const fills = [fill(), fill({ tradeId: '2', timestamp: 1_010_000 }), fill({ tradeId: '3', instrumentId: 2 })];
    await verifyAgainstTape(fills, async (id, start, end) => {
      calls.push([id, start, end]);
      return { trades: [], complete: true };
    });
    expect(calls).toHaveLength(2);
  });

  it('defers missing trades when the window was truncated', async () => {
    const out = await verifyAgainstTape([fill()], async () => ({ trades: [], complete: false }));
    expect(out.get('1:buy')).toEqual({ status: 'deferred' });
  });

  it('defers everything beyond the per-request query budget', async () => {
    const fills = Array.from({ length: 20 }, (_, i) => fill({ tradeId: String(i), timestamp: i * 60_000 }));
    let calls = 0;
    const out = await verifyAgainstTape(fills, async () => {
      calls++;
      return { trades: [], complete: true };
    });
    expect(calls).toBe(12);
    expect([...out.values()].filter((o) => o.status === 'deferred')).toHaveLength(8);
  });
});
