import { describe, expect, it } from 'vitest';
import type { Order, Position } from '@polyperp/shared';
import { chartLines, closeQuantity, CloseSizeError, groupingSteps, groupLevels, slippageLimit } from './trading-tools';

describe('order book grouping', () => {
  it('offers the tick and its multiples without float noise', () => {
    expect(groupingSteps(0.1)).toEqual([0.1, 1, 10, 100]);
    expect(groupingSteps(0.00001)).toEqual([0.00001, 0.0001, 0.001, 0.01]);
    expect(groupingSteps(0)).toEqual([]);
  });

  it('rounds bids down and asks up, summing sizes per bucket', () => {
    const bids = [{ price: 82_759.9, size: 1 }, { price: 82_755.1, size: 2 }, { price: 82_749.9, size: 4 }];
    expect(groupLevels(bids, 10, 'bid')).toEqual([{ price: 82_750, size: 3, orderCount: 0 }, { price: 82_740, size: 4, orderCount: 0 }]);
    const asks = [{ price: 82_760.1, size: 1 }, { price: 82_769.9, size: 2 }, { price: 82_770.1, size: 5 }];
    expect(groupLevels(asks, 10, 'ask')).toEqual([{ price: 82_770, size: 3, orderCount: 0 }, { price: 82_780, size: 5, orderCount: 0 }]);
    expect(groupLevels([{ price: 1.01, size: 1, orderCount: 2 }, { price: 1.02, size: 1, orderCount: 3 }], 0.1, 'ask')[0].orderCount).toBe(5);
  });

  it('never shows a grouped price better than the real one', () => {
    const bid = groupLevels([{ price: 0.16239, size: 1 }], 0.001, 'bid')[0];
    const ask = groupLevels([{ price: 0.16241, size: 1 }], 0.001, 'ask')[0];
    expect(bid.price).toBe(0.162);
    expect(ask.price).toBe(0.163);
  });

  it('keeps exact prices on the step grid', () => {
    expect(groupLevels([{ price: 100, size: 1 }], 0.01, 'bid')[0].price).toBe(100);
    expect(groupLevels([{ price: 100.01, size: 1 }], 0.01, 'ask')[0].price).toBe(100.01);
  });
});

describe('close quantity', () => {
  it('rounds partial closes down to the lot precision', () => {
    expect(closeQuantity(0.12083, 0.5, 5)).toBe(0.06041);
    expect(closeQuantity(0.12083, 0.25, 4)).toBe(0.0302);
    expect(closeQuantity(3, 0.75, 0)).toBe(2);
  });

  it('closes the full size at 100%', () => {
    expect(closeQuantity(0.12083, 1, 2)).toBe(0.12083);
  });

  it('refuses a partial close below the minimum order size', () => {
    expect(() => closeQuantity(0.001, 0.25, 3, 0.001)).toThrow(CloseSizeError);
    expect(() => closeQuantity(1, 0, 2)).toThrow(CloseSizeError);
  });
});

describe('slippage limit for market orders', () => {
  it('moves the reference by the tolerance and rounds outward', () => {
    expect(slippageLimit('buy', 82_759, 1, 1)).toBe(83_586.6);
    expect(slippageLimit('sell', 82_759, 1, 1)).toBe(81_931.4);
    expect(slippageLimit('buy', 0.16232, 0.5, 5)).toBe(0.16314);
    expect(slippageLimit('sell', 0.16232, 0.5, 5)).toBe(0.16150);
  });

  it('rejects nonsense inputs instead of sending an unbounded order', () => {
    expect(() => slippageLimit('buy', 0, 1, 2)).toThrow();
    expect(() => slippageLimit('buy', 100, 0, 2)).toThrow();
    expect(() => slippageLimit('buy', 100, 80, 2)).toThrow();
  });
});

describe('chart lines', () => {
  const pos = { id: 'p', marketId: '6', side: 'long', size: 0.5, entryPrice: 82_000, liquidationPrice: 74_000 } as Position;
  const order = (over: Partial<Order>) => ({ id: 'o', marketId: '6', side: 'buy', type: 'limit', price: 80_000, size: 1, filledSize: 0.25, status: 'open', ...over }) as Order;

  it('draws entry, liquidation and resting limit orders for this market only', () => {
    const lines = chartLines('6', [pos, { ...pos, marketId: '7' }], [order({}), order({ marketId: '7' }), order({ type: 'market' }), order({ status: 'filled' })], (n) => n.toString());
    expect(lines.map((l) => l.title)).toEqual(['Long 0.5 entry', 'Liquidation', 'Buy 0.75 @ 80000']);
  });

  it('draws TP/SL at their trigger price, not their limit price', () => {
    const lines = chartLines('6', [], [
      order({ side: 'sell', price: 89_000, tpsl: { kind: 'tp', scope: 'position', triggerPrice: 90_000 } }),
      order({ side: 'sell', price: 70_000, size: 0.5, filledSize: 0, tpsl: { kind: 'sl', scope: 'order', triggerPrice: 71_000 } }),
    ], (n) => n.toString());
    expect(lines).toEqual([
      { price: 90_000, color: '#00e676', title: 'TP position', style: 'dotted' },
      { price: 71_000, color: '#ff9f43', title: 'SL 0.5', style: 'dotted' },
    ]);
  });

  it('keeps an unrecognized venue status visible as a potentially active order', () => {
    const lines = chartLines('6', [], [order({ status: 'unknown' })], (n) => n.toString());
    expect(lines).toEqual([{ price: 80_000, color: '#7cc4ff', title: 'Buy 0.75 @ 80000', style: 'dashed' }]);
  });
});
