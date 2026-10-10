'use client';

import { create } from 'zustand';
import { api } from '@/lib/api';
import { mergeNotifications, toAppNotification, type AppNotification } from '@/lib/notifications';

interface NotificationState {
  items: AppNotification[];
  unread: number;
  loaded: boolean;
  load(token: string): Promise<void>;
  /** A live `notification` event from the Perps session. */
  push(payload: Record<string, unknown>, ts?: number): AppNotification | null;
  markAllRead(token: string): Promise<void>;
  reset(): void;
}

export const useNotifications = create<NotificationState>((set, get) => ({
  items: [],
  unread: 0,
  loaded: false,
  async load(token) {
    try {
      const { items, unread } = await api.getNotifications(token);
      const parsed = items.map((e) => toAppNotification(e)).filter((n): n is AppNotification => !!n);
      const merged = mergeNotifications(get().items, parsed);
      set({ items: merged, unread: unread ?? merged.filter((n) => !n.read).length, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  push(payload, ts) {
    const n = toAppNotification(payload, ts ?? Date.now());
    if (!n) return null;
    const seen = get().items.some((x) => x.id === n.id);
    set({ items: mergeNotifications(get().items, [n]), unread: seen ? get().unread : get().unread + 1 });
    return seen ? null : n;
  },
  async markAllRead(token) {
    const newest = get().items[0];
    if (!newest) return;
    set({ items: get().items.map((n) => ({ ...n, read: true })), unread: 0 });
    try { await api.markNotificationsRead(token, { id: newest.id, timestamp: newest.ts }); } catch { /* next load restores the true count */ }
  },
  reset() { set({ items: [], unread: 0, loaded: false }); },
}));
