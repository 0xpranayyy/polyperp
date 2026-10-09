'use client';

import { create } from 'zustand';
import type { Order } from '@polyperp/shared';
import { api } from '@/lib/api';
import { isRateLimited, isRateLimitError, noteRateLimited, retryAfterSeconds } from '@/lib/rate-limit';

/**
 * Open orders shared by the orders panel and the chart, behind one loader.
 * Concurrent callers share the in-flight request, and non-forced refreshes
 * within MIN_GAP_MS reuse the last result, so two consumers never double the
 * request rate.
 */
const MIN_GAP_MS = 5_000;

interface OpenOrdersState { orders: Order[]; at: number }
export const useOpenOrdersStore = create<OpenOrdersState>(() => ({ orders: [], at: 0 }));

let inflight: Promise<void> | null = null;

export function refreshOpenOrders(token: string | null, force = false): Promise<void> {
  if (!token || isRateLimited()) return Promise.resolve();
  if (inflight) return inflight;
  if (!force && Date.now() - useOpenOrdersStore.getState().at < MIN_GAP_MS) return Promise.resolve();
  inflight = (async () => {
    try {
      const orders = await api.getOpenOrders(token);
      useOpenOrdersStore.setState({ orders, at: Date.now() });
    } catch (err) {
      if (isRateLimitError(err)) noteRateLimited(retryAfterSeconds(err));
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
