'use client';

import { create } from 'zustand';
import { api } from '@/lib/api';
import { loadSettings } from '@/lib/settings-store';
import { logAudit } from '@/lib/audit-log';

/**
 * TWAP runner: places equal market slices (slippage-capped IOC) at a fixed
 * interval. It runs in this browser tab only. Progress is saved on this device,
 * so after a reload or crash a running job comes back as "interrupted" and
 * continues only when the user presses Resume (never automatically).
 * Browsers may delay timers in background tabs, so slices can run late there. It stops on the first failed slice rather than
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
  status: 'running' | 'stopped' | 'finished' | 'failed' | 'interrupted';
  error: string | null;
  startedAt: number;
}

interface TwapState {
  jobs: TwapJob[];
  start(job: Omit<TwapJob, 'id' | 'done' | 'nextAt' | 'status' | 'error' | 'startedAt'>, token: string): string;
  hydrated: boolean;
  hydrate(): void;
  stop(id: string): void;
  resume(id: string, token: string): void;
  dismiss(id: string): void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const STORAGE_KEY = 'px_twap_jobs';

function loadJobs(): TwapJob[] {
  if (typeof window === 'undefined') return [];
  try {
    const jobs = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as TwapJob[];
    // Nothing runs after a reload until the user resumes it.
    return jobs.map((j) => (j.status === 'running' ? { ...j, status: 'interrupted' as const, nextAt: null } : j));
  } catch { return []; }
}
function saveJobs(jobs: TwapJob[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(jobs.slice(0, 20))); } catch { /* storage unavailable */ }
}

export const useTwap = create<TwapState>((rawSet, get) => {
  const set = (p: { jobs: TwapJob[] }) => { rawSet(p); saveJobs(p.jobs); };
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
    hydrated: false,
    hydrate() { if (!get().hydrated) { rawSet({ jobs: loadJobs(), hydrated: true }); } },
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
    resume(id, token) {
      const job = get().jobs.find((j) => j.id === id);
      if (!job || job.status !== 'interrupted' || timers.has(id)) return;
      patch(id, { status: 'running', error: null, nextAt: Date.now() });
      void runSlice(id, token);
    },
    dismiss(id) { get().stop(id); set({ jobs: get().jobs.filter((j) => j.id !== id) }); },
  };
});
