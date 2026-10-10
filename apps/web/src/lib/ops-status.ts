'use client';

import { create } from 'zustand';

export interface OpsStatus { tradingPaused: boolean; walletSetupPaused: boolean; notice: string | null }

const REFRESH_MS = 60_000;
const OPEN: OpsStatus = { tradingPaused: false, walletSetupPaused: false, notice: null };

/**
 * Operator pause switches from /api/ops/status, refreshed every minute.
 * A failed fetch keeps the last known state; the server still enforces the
 * wallet-setup pause on its own.
 */
export const useOpsStatus = create<OpsStatus & { loadedAt: number; refresh(): Promise<void> }>((set) => ({
  ...OPEN,
  loadedAt: 0,
  async refresh() {
    try {
      const res = await fetch('/api/ops/status', { cache: 'no-store' });
      if (!res.ok) return;
      const s = (await res.json()) as Partial<OpsStatus>;
      set({ tradingPaused: !!s.tradingPaused, walletSetupPaused: !!s.walletSetupPaused, notice: s.notice ?? null, loadedAt: Date.now() });
    } catch { /* keep the last known state */ }
  },
}));

export function startOpsStatusPolling(): () => void {
  void useOpsStatus.getState().refresh();
  const t = setInterval(() => void useOpsStatus.getState().refresh(), REFRESH_MS);
  return () => clearInterval(t);
}

export const isTradingPaused = () => useOpsStatus.getState().tradingPaused;
