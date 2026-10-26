import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Order } from '@polyperp/shared';

vi.mock('@/lib/api', () => ({ api: { getOpenOrders: vi.fn() } }));

import { api } from '@/lib/api';
import { clearRateLimit } from './rate-limit';
import { refreshOpenOrders, useOpenOrdersStore } from './open-orders';

const makeOrder = (id: string) => ({ id, marketId: 'BTC-USD' }) as Order;

describe('open order snapshot state', () => {
  beforeEach(() => {
    clearRateLimit();
    useOpenOrdersStore.setState({ orders: [], at: 0, accountKey: null, status: 'idle', error: null });
    vi.mocked(api.getOpenOrders).mockReset();
  });

  it('distinguishes a confirmed empty result from a failed fetch', async () => {
    vi.mocked(api.getOpenOrders).mockResolvedValueOnce([]);
    await refreshOpenOrders('0xabc', true);
    expect(useOpenOrdersStore.getState()).toMatchObject({ status: 'success', orders: [], error: null });

    vi.mocked(api.getOpenOrders).mockRejectedValueOnce(new Error('network unavailable'));
    await refreshOpenOrders('0xabc', true);
    expect(useOpenOrdersStore.getState()).toMatchObject({ status: 'success', orders: [], error: 'Could not load open orders. Your order status has not been confirmed.' });
  });

  it('retains the last confirmed snapshot when refresh fails', async () => {
    vi.mocked(api.getOpenOrders).mockResolvedValueOnce([makeOrder('order-1')]);
    await refreshOpenOrders('0xabc', true);
    vi.mocked(api.getOpenOrders).mockRejectedValueOnce(new Error('network unavailable'));

    await refreshOpenOrders('0xabc', true);
    expect(useOpenOrdersStore.getState()).toMatchObject({
      status: 'success',
      orders: [expect.objectContaining({ id: 'order-1' })],
      error: 'Could not load open orders. Your order status has not been confirmed.',
    });
  });

  it('does not let a delayed response for another account overwrite the active account', async () => {
    let finishFirst!: (orders: Order[]) => void;
    const firstRequest = new Promise<Order[]>((resolve) => { finishFirst = resolve; });
    vi.mocked(api.getOpenOrders)
      .mockReturnValueOnce(firstRequest)
      .mockResolvedValueOnce([makeOrder('account-b-order')]);

    const first = refreshOpenOrders('0xaccount-a', true);
    await refreshOpenOrders('0xaccount-b', true);
    finishFirst([makeOrder('account-a-order')]);
    await first;

    expect(useOpenOrdersStore.getState()).toMatchObject({
      accountKey: '0xaccount-b',
      status: 'success',
      orders: [expect.objectContaining({ id: 'account-b-order' })],
    });
  });
});
