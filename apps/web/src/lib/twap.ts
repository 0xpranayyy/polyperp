'use client';

import { create } from 'zustand';
import { api } from '@/lib/api';
import { loadSettings } from '@/lib/settings-store';
import { logAudit } from '@/lib/audit-log';

/**
 * TWAP runner: places equal market slices (slippage-capped IOC) at a fixed
 * interval. It runs in this browser tab only; closing or reloading the tab
 * stops it, and the UI says so. It stops on the first failed slice rather than
 * pressing on, so a rejected order never turns into a burst of retries.
 */
export interface TwapJob {
  id: string;
  marketId: string;
  symbol: string;
  side: 'buy' | 'sell';
  sliceSizes: number[];
  intervalMs: number;
  leverage: number;
  marginMode: 'isolated' | 'cross';
  reduceOnly: boolean;
  done: number;
  nextAt: number | null;
  status: 'running' | 'stopped' | 'finished' | 'failed';
  error: string | null;
  startedAt: number;
}

interface TwapState {
  jobs: TwapJob[];
  start(job: Omit<TwapJob, 'id' | 'done' | 'nextAt' | 'status' | 'error' | 'startedAt'>, token: string): string;
  stop(id: string): void;
  dismiss(id: string): void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useTwap = create<TwapState>((set, get) => {
  const patch = (id: string, p: Partial<TwapJob>) => set({ jobs: get().jobs.map((j) => (j.id === id ? { ...j, ...p } : j)) });

  const runSlice = async (id: string, token: string) => {
    const job = get().jobs.find((j) => j.id === id);
    if (!job || job.status !== 'running') return;
    const size = job.sliceSizes[job.done];
    try {
      await api.placeOrder(token, {
        marketId: job.marketId, side: job.side, type: 'market', size,
        leverage: job.leverage, marginMode: job.marginMode, reduceOnly: job.reduceOnly,
        maxSlippagePct: loadSettings(token).trading.maxSlippagePct || 1,
      });
      const done = job.done + 1;
      const finished = done >= job.sliceSizes.length;
      patch(id, { done, status: finished ? 'finished' : 'running', nextAt: finished ? null : Date.now() + job.intervalMs });
      if (finished) logAudit('order.place', `TWAP ${job.side} ${job.symbol} finished: ${done} slices`, { ok: true });
      else timers.set(id, setTimeout(() => void runSlice(id, token), job.intervalMs));
    } catch (e) {
      patch(id, { status: 'failed', nextAt: null, error: e instanceof Error ? e.message : 'Slice failed' });
      logAudit('order.place', `TWAP ${job.side} ${job.symbol} stopped after ${job.done} slices`, { ok: false });
    }
  };

  return {
    jobs: [],
    start(input, token) {
      const id = `twap-${Date.now()}`;
      const job: TwapJob = { ...input, id, done: 0, nextAt: Date.now(), status: 'running', error: null, startedAt: Date.now() };
      set({ jobs: [job, ...get().jobs] });
      void runSlice(id, token);
      return id;
    },
    stop(id) {
      const t = timers.get(id);
      if (t) clearTimeout(t);
      timers.delete(id);
      patch(id, { status: 'stopped', nextAt: null });
    },
    dismiss(id) { get().stop(id); set({ jobs: get().jobs.filter((j) => j.id !== id) }); },
  };
});
