'use client';

import { useEffect } from 'react';
import { useCloudSync, type SyncKey } from '@/lib/cloud-sync';

const PUSH_DELAY_MS = 1500;
const FOCUS_PULL_MS = 60_000;

/** Pulls synced preferences on load and on focus (at most once a minute) and pushes local changes. */
export function CloudSyncRunner() {
  useEffect(() => {
    void useCloudSync.getState().init();
    const timers = new Map<SyncKey, ReturnType<typeof setTimeout>>();
    const onChanged = (e: Event) => {
      const key = (e as CustomEvent<{ key: SyncKey }>).detail?.key;
      if (!key || useCloudSync.getState().status !== 'on') return;
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => void useCloudSync.getState().push(key), PUSH_DELAY_MS));
    };
    let lastPull = Date.now();
    const onFocus = () => {
      if (useCloudSync.getState().status !== 'on' || Date.now() - lastPull < FOCUS_PULL_MS) return;
      lastPull = Date.now();
      void useCloudSync.getState().syncNow();
    };
    window.addEventListener('px:prefs-changed', onChanged);
    window.addEventListener('focus', onFocus);
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      window.removeEventListener('px:prefs-changed', onChanged);
      window.removeEventListener('focus', onFocus);
    };
  }, []);
  return null;
}
