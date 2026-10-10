import { describe, expect, it } from 'vitest';
import type { Position } from '@polyperp/shared';
import { moveToLiquidation, shockPositions } from './portfolio-risk';

const pos = (over: Partial<Position>): Position => ({
  id: 'p', userId: 'u', marketId: '6', symbol: 'BTC-USD', side: 'long', size: 1, entryPrice: 100, markPrice: 100,
  leverage: 10, marginMode: 'isolated', margin: 10, liquidationPrice: 91, unrealizedPnl: 0, realizedPnl: 0, fundingPaid: 0, updatedAt: '', ...over,
});

describe('portfolio stress test', () => {
  it('moves PnL by direction and flags liquidations', () => {
    const r = shockPositions([pos({ id: 'L' }), pos({ id: 'S', side: 'short', size: 2, liquidationPrice: 108 })], -10);
    expect(r.rows.find((x) => x.id === 'L')).toMatchObject({ markAfter: 90, pnlChange: -10, liquidated: true });
    expect(r.rows.find((x) => x.id === 'S')).toMatchObject({ pnlChange: 20, liquidated: false });
    expect(r.pnlChange).toBe(10);
    expect(r.liquidated).toBe(1);
    expect(r.atRisk).toBe(2);
  });

  it('liquidates shorts on a rally and only shocks matching positions', () => {
    const short = pos({ id: 'S', side: 'short', liquidationPrice: 108 });
    expect(shockPositions([short], 10).rows[0].liquidated).toBe(true);
    expect(shockPositions([short], 10, () => false).rows[0]).toMatchObject({ pnlChange: 0, liquidated: false });
  });

  it('reports the move to liquidation, or null when unknown', () => {
    expect(moveToLiquidation({ markPrice: 100, liquidationPrice: 91 })).toBeCloseTo(-9);
    expect(moveToLiquidation({ markPrice: 100, liquidationPrice: 0 })).toBeNull();
  });
});
