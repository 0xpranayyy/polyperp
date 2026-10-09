'use client';

import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { api } from '@/lib/api';
import { loadSettings } from '@/lib/settings-store';
import { useStore } from '@/lib/store';
import { useTradingSession } from '@/hooks/use-trading-session';
import { logAudit } from '@/lib/audit-log';

/** If PerpsX stops re-arming, Polymarket cancels all open orders this long after the last re-arm. */
export const AUTO_CANCEL_WINDOW_MS = 60_000;
const REARM_EVERY_MS = 20_000;

interface GuardState { armed: boolean; deadline: number | null; error: string | null }
export const useAutoCancelState = create<GuardState>(() => ({ armed: false, deadline: null, error: null }));

/**
 * Dead-man switch (docs: PerpsSession.armAutoCancel). While enabled in
 * Settings and a session is open, re-arms a 60-second cancel-all every 20
 * seconds. A missed re-arm is fail-safe: the last armed deadline still fires.
 * Turning it off, or closing the session, disarms it.
 */
export function AutoCancelGuard() {
  const token = useStore((s) => s.token);
  const { canTrade } = useTradingSession();
  const enabledRef = useRef(false);

  useEffect(() => {
    if (!token || !canTrade) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let disposed = false;

    const arm = async () => {
      try {
        const cancelAt = Date.now() + AUTO_CANCEL_WINDOW_MS;
        await api.armAutoCancel(cancelAt);
        if (!disposed) useAutoCancelState.setState({ armed: true, deadline: cancelAt, error: null });
      } catch (e) {
        if (!disposed) useAutoCancelState.setState({ error: e instanceof Error ? e.message : 'Could not arm auto-cancel' });
      }
    };
    const stop = async (disarm: boolean) => {
      if (timer) clearInterval(timer);
      timer = null;
      if (disarm) { try { await api.disarmAutoCancel(); } catch { /* the armed deadline still lapses */ } }
      useAutoCancelState.setState({ armed: false, deadline: null });
    };
    const sync = () => {
      const enabled = !!loadSettings(token).trading.autoCancel;
      if (enabled && !enabledRef.current) {
        enabledRef.current = true;
        logAudit('autocancel', 'Auto-cancel enabled', { wallet: token });
        void arm();
        timer = setInterval(() => void arm(), REARM_EVERY_MS);
      } else if (!enabled && enabledRef.current) {
        enabledRef.current = false;
        logAudit('autocancel', 'Auto-cancel disabled', { wallet: token });
        void stop(true);
      }
    };
    sync();
    window.addEventListener('perpsx:settings', sync);
    return () => {
      disposed = true;
      window.removeEventListener('perpsx:settings', sync);
      // Unmount (navigation away from the app shell or session close): stop re-arming.
      // Not disarmed here on purpose: a closing tab is exactly when it should fire.
      if (timer) clearInterval(timer);
      enabledRef.current = false;
      useAutoCancelState.setState({ armed: false, deadline: null });
    };
  }, [token, canTrade]);

  return null;
}
