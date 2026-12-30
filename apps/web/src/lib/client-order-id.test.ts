import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaceOrderRequest } from '@polyperp/shared';
import { orderFingerprint, releaseClientOrderId, reserveClientOrderId } from './client-order-id';

const order: PlaceOrderRequest = { marketId: '6', side: 'buy', type: 'market', size: 1, leverage: 5, marginMode: 'isolated' };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe('client order id protection', () => {
  it('reuses the same id while the outcome is unresolved and releases after confirmation', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    const fingerprint = orderFingerprint(order);
    const id = reserveClientOrderId(fingerprint);
    expect(reserveClientOrderId(fingerprint)).toBe(id);
    releaseClientOrderId(fingerprint);
    expect(reserveClientOrderId(fingerprint)).not.toBe(id);
  });
  it('distinguishes different protective parameters', () => {
    expect(orderFingerprint({ ...order, maxSlippagePct: 1 })).not.toBe(orderFingerprint({ ...order, maxSlippagePct: 2 }));
    expect(orderFingerprint({ ...order, takeProfitPrice: 120 })).not.toBe(orderFingerprint({ ...order, takeProfitPrice: 130 }));
  });
});
