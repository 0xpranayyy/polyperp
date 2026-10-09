'use client';

import { create } from 'zustand';

const KEY = 'perpsx:watchlist';

function read(): string[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
  } catch {
    return [];
  }
}

interface WatchlistState {
  ids: string[];
  hydrated: boolean;
  hydrate: () => void;
  toggle: (id: string) => void;
}

/** Starred market ids, kept in this browser only (listed in the privacy policy). */
export const useWatchlist = create<WatchlistState>((set, get) => ({
  ids: [],
  hydrated: false,
  hydrate: () => { if (!get().hydrated) set({ ids: read(), hydrated: true }); },
  toggle: (id) => {
    const ids = get().ids.includes(id) ? get().ids.filter((x) => x !== id) : [id, ...get().ids];
    set({ ids });
    try { window.localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* storage blocked: session-only */ }
  },
}));
