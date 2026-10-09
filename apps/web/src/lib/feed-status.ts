'use client';

import { create } from 'zustand';

/**
 * Market-data freshness, written by WebSocketProvider. UI shows this instead
 * of a static "Live" label, so the claim is always backed by a real update time.
 */
export type FeedMode = 'connecting' | 'stream' | 'poll' | 'offline';

interface FeedStatusState {
  mode: FeedMode;
  lastUpdate: number | null;
  setMode: (mode: FeedMode) => void;
  markUpdated: () => void;
}

export const useFeedStatus = create<FeedStatusState>((set) => ({
  mode: 'connecting',
  lastUpdate: null,
  setMode: (mode) => set((s) => (s.mode === mode ? s : { mode })),
  markUpdated: () => set({ lastUpdate: Date.now() }),
}));
