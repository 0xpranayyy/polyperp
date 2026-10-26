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
export const EMPTY_OPEN_ORDERS: Order[] = [];

type LoadStatus = 'idle' | 'loading' | 'success' | 'error';
interface OpenOrdersState {
  orders: Order[];
  at: number;
  accountKey: string | null;
  status: LoadStatus;
  error: string | null;
}
export const useOpenOrdersStore = create<OpenOrdersState>(() => ({
  orders: [], at: 0, accountKey: null, status: 'idle', error: null,
}));

const inflight = new Map<string, Promise<void>>();

export function refreshOpenOrders(token: string | null, force = false): Promise<void> {
  if (!token) {
    useOpenOrdersStore.setState({ orders: [], at: 0, accountKey: null, status: 'idle', error: null });
    return Promise.resolve();
  }
  const accountKey = token.toLowerCase();
  const state = useOpenOrdersStore.getState();
  const sameAccount = state.accountKey === accountKey;
  if (!sameAccount) {
    useOpenOrdersStore.setState({ orders: [], at: 0, accountKey, status: 'loading', error: null });
  }
  const active = inflight.get(accountKey);
  if (active) return active;
  if (isRateLimited()) {
    useOpenOrdersStore.setState({ status: sameAccount && state.status === 'success' ? 'success' : 'error', error: 'Polymarket is rate limiting requests. Try again shortly.' });
    return Promise.resolve();
  }
  if (!force && state.accountKey === accountKey && Date.now() - state.at < MIN_GAP_MS) return Promise.resolve();
  useOpenOrdersStore.setState((current) => ({
    ...current,
    accountKey,
    status: current.accountKey === accountKey && current.status === 'success' ? 'success' : 'loading',
    error: null,
  }));
  const request = (async () => {
    try {
      const orders = await api.getOpenOrders(token);
      useOpenOrdersStore.setState((current) => current.accountKey === accountKey
        ? { ...current, orders, at: Date.now(), status: 'success', error: null }
        : current);
    } catch (err) {
      if (isRateLimitError(err)) noteRateLimited(retryAfterSeconds(err));
      useOpenOrdersStore.setState((current) => current.accountKey === accountKey
        ? { ...current, status: current.at > 0 ? 'success' : 'error', error: isRateLimitError(err)
          ? 'Polymarket is rate limiting requests. Try again shortly.'
          : 'Could not load open orders. Your order status has not been confirmed.' }
        : current);
    } finally {
      inflight.delete(accountKey);
    }
  })();
  inflight.set(accountKey, request);
  return request;
}
