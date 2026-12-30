import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Market } from '@polyperp/shared';
import { buildPlaceOrderRequest, formatLimitOrderPrice, newClientOrderId, validateOrderPreTrade } from './orders';

const market = { id: '6', instrumentId: 6, symbol: 'BTC-USD', markPrice: 82_759, priceDecimals: 1, quantityDecimals: 5, minOrderSize: 0.0001 } as unknown as Market;
const book = { asks: [{ price: '82760.0', quantity: '1' }], bids: [{ price: '82758.0', quantity: '1' }] } as never;

afterEach(() => vi.unstubAllGlobals());

describe('mobile-compatible client order ids', () => {
  it('creates an exchange-format UUID when the browser lacks crypto.randomUUID', () => {
    let nextByte = 1;
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        for (let i = 0; i < bytes.length; i++) bytes[i] = nextByte++;
        return bytes;
      },
    });

    const id = newClientOrderId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id[12]).toBe('4');
    expect(id[16]).toMatch(/[89ab]/);
    expect(id).not.toMatch(/^0+$/);
  });
});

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

describe('conservative limit-price precision', () => {
  it('does not make a buy or sell limit more aggressive when rounding', () => {
    expect(formatLimitOrderPrice('buy', 82760.49, 1)).toBe('82760.0');
    expect(formatLimitOrderPrice('sell', 82760.41, 1)).toBe('82761.0');
  });
});

describe('pre-trade numeric validation', () => {
  const order = { marketId: '6', side: 'buy', type: 'market', size: 0.1, leverage: 5, marginMode: 'isolated' } as const;

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])('rejects non-finite size %s before request construction', (size) => {
    expect(() => validateOrderPreTrade({ ...order, size }, market, null, market.markPrice)).toThrow(/check your order/i);
  });

  it('rejects non-finite leverage and slippage before signing', () => {
    expect(() => validateOrderPreTrade({ ...order, leverage: Number.NaN }, market, null, market.markPrice)).toThrow(/greater than zero/i);
    expect(() => validateOrderPreTrade({ ...order, maxSlippagePct: Number.POSITIVE_INFINITY }, market, null, market.markPrice)).toThrow(/slippage limit/i);
  });

  it('rejects insufficient collateral and leverage above the instrument cap', () => {
    expect(() => validateOrderPreTrade({ ...order, leverage: 50 }, { ...market, maxLeverage: 20 }, null, market.markPrice)).toThrow(/max leverage|check your order/i);
    expect(() => validateOrderPreTrade(order, market, { availableBalance: 1 } as never, market.markPrice)).toThrow(/not enough margin/i);
  });

  it('checks minimum notional after quantity rounding and rounds limit prices conservatively', () => {
    const constrained = { ...market, quantityDecimals: 2, minNotional: 100 };
    expect(() => validateOrderPreTrade({ ...order, size: 0.019 }, constrained, null, 6000)).toThrow(/minimum order notional/i);
    expect(formatLimitOrderPrice('buy', 82760.49, 1)).toBe('82760.0');
    expect(formatLimitOrderPrice('sell', 82760.41, 1)).toBe('82761.0');
  });
});
