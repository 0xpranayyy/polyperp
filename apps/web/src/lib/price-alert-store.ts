'use client';

import { create } from 'zustand';
import { loadAlerts, newAlert, saveAlerts, type PriceAlert } from '@/lib/price-alerts';

interface AlertState {
  alerts: PriceAlert[];
  loaded: boolean;
  load(): void;
  reload(): void;
  add(marketId: string, symbol: string, price: number, mark: number): PriceAlert;
  remove(id: string): void;
  markTriggered(id: string): void;
  clearTriggered(): void;
}

export const usePriceAlerts = create<AlertState>((set, get) => ({
  alerts: [],
  loaded: false,
  load() { if (!get().loaded) set({ alerts: loadAlerts(), loaded: true }); },
  reload() { set({ alerts: loadAlerts(), loaded: true }); },
  add(marketId, symbol, price, mark) {
    const a = newAlert(marketId, symbol, price, mark);
    const alerts = [a, ...get().alerts];
    set({ alerts }); saveAlerts(alerts);
    return a;
  },
  remove(id) { const alerts = get().alerts.filter((a) => a.id !== id); set({ alerts }); saveAlerts(alerts); },
  markTriggered(id) { const alerts = get().alerts.map((a) => (a.id === id ? { ...a, triggeredAt: Date.now() } : a)); set({ alerts }); saveAlerts(alerts); },
  clearTriggered() { const alerts = get().alerts.filter((a) => a.triggeredAt == null); set({ alerts }); saveAlerts(alerts); },
}));
