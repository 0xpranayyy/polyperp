import { describe, expect, it } from 'vitest';
import type { Market } from '@polyperp/shared';
import { buildPlaceOrderRequest } from './orders';

const market = { id: '6', instrumentId: 6, symbol: 'BTC-USD', markPrice: 82_759, priceDecimals: 1, quantityDecimals: 5, minOrderSize: 0.0001 } as unknown as Market;
const book = { asks: [{ price: '82760.0', quantity: '1' }], bids: [{ price: '82758.0', quantity: '1' }] } as never;

describe('market orders with a slippage limit', () => {
  it('sends an IOC limit at the worst acceptable price from the best ask', () => {
    const req = buildPlaceOrderRequest(market, { marketId: '6', side: 'buy', type: 'market', size: 0.1, leverage: 5, marginMode: 'isolated', maxSlippagePct: 1 }, book) as { price?: string; timeInForce: string };
    expect(req.timeInForce).toBe('ioc');
    // 82760 × 1.01 = 83587.6; prices allow 5 significant figures, so the cap rounds inward.
    expect(req.price).toBe('83587.0');
  });

  it('uses the best bid for sells and rounds down', () => {
    const req = buildPlaceOrderRequest(market, { marketId: '6', side: 'sell', type: 'market', size: 0.1, leverage: 5, marginMode: 'isolated', maxSlippagePct: 0.5 }, book) as { price?: string };
    expect(req.price).toBe('82345.0'); // 82758 × 0.995 = 82344.2, inward to 5 sig figs
  });

  it('falls back to the mark price without a book', () => {
    const req = buildPlaceOrderRequest(market, { marketId: '6', side: 'buy', type: 'market', size: 0.1, leverage: 5, marginMode: 'isolated', maxSlippagePct: 2 }, null) as { price?: string };
    expect(req.price).toBe('84414.0'); // 82759 × 1.02 = 84414.2, inward
  });

  it('rounds outward when inward rounding would no longer cross the best price', () => {
    const tight = { asks: [{ price: '82760.4', quantity: '1' }], bids: [] } as never;
    const req = buildPlaceOrderRequest(market, { marketId: '6', side: 'buy', type: 'market', size: 0.1, leverage: 5, marginMode: 'isolated', maxSlippagePct: 0.0005 }, tight) as { price?: string };
    expect(Number(req.price)).toBeGreaterThanOrEqual(82760.4);
  });

  it('still sends an unbounded market order only when no tolerance is given', () => {
    const req = buildPlaceOrderRequest(market, { marketId: '6', side: 'buy', type: 'market', size: 0.1, leverage: 5, marginMode: 'isolated' }, book) as { price?: string };
    expect(req.price).toBeUndefined();
  });
});
