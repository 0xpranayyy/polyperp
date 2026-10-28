import { describe, expect, it } from 'vitest';
import { assertPerpsCancelAccepted } from './cancel-result';
import type { PerpsOrderId } from '@polymarket/bindings/perps';

const orderId = 123 as PerpsOrderId;

describe('assertPerpsCancelAccepted', () => {
  it('accepts an exchange-confirmed cancellation acknowledgement', () => {
    expect(() => assertPerpsCancelAccepted({ status: 'ok', orderId, clientOrderId: undefined })).not.toThrow();
  });

  it('does not treat an order-level rejection as successful cancellation', () => {
    expect(() => assertPerpsCancelAccepted({ status: 'err', orderId, clientOrderId: undefined, error: 'order_not_found' })).toThrow('order_not_found');
  });
});
