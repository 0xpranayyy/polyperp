import { describe, expect, it } from 'vitest';
import type { Order, Position } from '@polyperp/shared';
import { isEditablePositionTpSl, isSameProtectiveOrder, validatePositionTpSlEdit } from './tpsl-edit';

const baseOrder: Order = {
  id: '123', userId: 'wallet', marketId: 'BTC-USD', side: 'sell', type: 'limit', price: 110,
  size: 1, filledSize: 0, leverage: 2, marginMode: 'isolated', timeInForce: 'GTC',
  postOnly: false, reduceOnly: true, status: 'open', sequence: 0,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  tpsl: { kind: 'tp', scope: 'position', triggerPrice: 110 },
};
const longPosition: Position = {
  id: 'position', userId: 'wallet', marketId: 'BTC-USD', symbol: 'BTC', side: 'long',
  size: 1, entryPrice: 100, markPrice: 105, liquidationPrice: 50, unrealizedPnl: 5,
  realizedPnl: 0, fundingPaid: 0, updatedAt: '2026-01-01T00:00:00Z',
  margin: 50, leverage: 2, marginMode: 'isolated', positionValue: 105,
};

describe('position TP/SL edit safeguards', () => {
  it('allows only open, reduce-only, whole-position protective orders', () => {
    expect(isEditablePositionTpSl(baseOrder)).toBe(true);
    expect(isEditablePositionTpSl({ ...baseOrder, reduceOnly: false })).toBe(false);
    expect(isEditablePositionTpSl({ ...baseOrder, status: 'partial' })).toBe(false);
    expect(isEditablePositionTpSl({ ...baseOrder, tpsl: { ...baseOrder.tpsl!, scope: 'order' } })).toBe(false);
  });

  it('checks mark direction, market tick size, and confirmed position', () => {
    expect(validatePositionTpSlEdit(baseOrder, longPosition, 111, 1)).toBeNull();
    expect(validatePositionTpSlEdit(baseOrder, longPosition, 104, 1)).toContain('above');
    expect(validatePositionTpSlEdit(baseOrder, longPosition, 110.5, 1)).toContain('tick size');
    expect(validatePositionTpSlEdit(baseOrder, undefined, 111, 1)).toContain('position could not be confirmed');
  });

  it('detects an order changed since the edit dialog was opened', () => {
    expect(isSameProtectiveOrder(baseOrder, baseOrder)).toBe(true);
    expect(isSameProtectiveOrder({ ...baseOrder, updatedAt: '2026-01-01T00:01:00Z' }, baseOrder)).toBe(false);
  });
});
