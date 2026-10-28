import type { PerpsCancelOrderResult } from '@polymarket/bindings/perps';

/** A resolved SDK call may still contain an order-level rejection. */
export function assertPerpsCancelAccepted(result: PerpsCancelOrderResult): void {
  if (result.status === 'err') throw new Error(`Polymarket rejected cancellation: ${result.error}`);
}
