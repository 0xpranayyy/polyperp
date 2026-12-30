import type { PlaceOrderRequest } from '@polyperp/shared';
import { newClientOrderId } from '@/lib/polymarket/orders';

const INFLIGHT_TTL_MS = 60_000;
const PREFIX = 'perpsx:cloid:';

function storageKey(fingerprint: string) {
  return `${PREFIX}${fingerprint}`;
}

/** Stable fingerprint for duplicate-submit protection within TTL window. */
export function orderFingerprint(order: PlaceOrderRequest): string {
  return [
    order.marketId,
    order.side,
    order.type,
    order.size,
    order.price ?? 'mkt',
    order.timeInForce ?? 'GTC',
    order.postOnly ? '1' : '0',
    order.reduceOnly ? '1' : '0',
    order.leverage,
    order.marginMode,
    order.maxSlippagePct ?? 'default',
    order.takeProfitPrice ?? 'none',
    order.stopLossPrice ?? 'none',
  ].join(':');
}

/** Reuse in-flight client order id for identical submissions within TTL. */
export function reserveClientOrderId(fingerprint: string): string {
  if (typeof sessionStorage === 'undefined') return newClientOrderId();
  try {
    const raw = sessionStorage.getItem(storageKey(fingerprint));
    if (raw) {
      const parsed = JSON.parse(raw) as { id: string; at: number };
      if (Date.now() - parsed.at < INFLIGHT_TTL_MS && parsed.id) {
        // Keep the exchange idempotency key alive while an unresolved order is
        // being checked, so repeated identical submits cannot silently switch
        // to a fresh id after the original one-minute window.
        sessionStorage.setItem(storageKey(fingerprint), JSON.stringify({ id: parsed.id, at: Date.now() }));
        return parsed.id;
      }
    }
  } catch { /* */ }
  const id = newClientOrderId();
  try {
    sessionStorage.setItem(storageKey(fingerprint), JSON.stringify({ id, at: Date.now() }));
  } catch { /* quota */ }
  return id;
}

export function releaseClientOrderId(fingerprint: string) {
  if (typeof sessionStorage === 'undefined') return;
  try { sessionStorage.removeItem(storageKey(fingerprint)); } catch { /* */ }
}
