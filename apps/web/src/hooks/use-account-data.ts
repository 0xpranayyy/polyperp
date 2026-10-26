'use client';

import { useCallback, useEffect, useState } from 'react';
import { useStore } from '@/lib/store';
import { useTradingSession } from '@/hooks/use-trading-session';
import { onSessionMetaChange } from '@/lib/polymarket/session';
import { trackPositionChanges } from '@/lib/activity-client';

/** Load wallet, positions, and fills once the Polymarket session is ready. */
export function useAccountData(pollMs = 0) {
  const {
    token,
    wallet,
    positions,
    recentFills,
    refreshWallet,
    refreshPositions,
    refreshFills,
    refreshMarkets,
    markets,
  } = useStore();
  const { canTrade, expired, nearExpiry, renewing, renew, walletReady, walletLoading, walletFailed, retryWallet, restoreState, restoreStage, sessionOpenPending } = useTradingSession();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (token) trackPositionChanges(token, positions);
  }, [token, positions]);

  const refresh = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    if (!canTrade) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      if (markets.length === 0) await refreshMarkets();
      await Promise.all([refreshWallet(), refreshPositions(), refreshFills()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load account data');
    } finally {
      setLoading(false);
    }
  }, [token, canTrade, markets.length, refreshMarkets, refreshWallet, refreshPositions, refreshFills]);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    if (!canTrade) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void refresh();
  }, [token, canTrade, refresh]);

  useEffect(() => {
    if (!token || !canTrade || pollMs <= 0) return;
    const interval = setInterval(() => { void refresh(); }, pollMs);
    return () => clearInterval(interval);
  }, [token, canTrade, pollMs, refresh]);

  useEffect(() => {
    if (!token) return;
    return onSessionMetaChange(() => {
      if (canTrade) void refresh();
    });
  }, [token, canTrade, refresh]);

  return {
    token,
    wallet,
    positions,
    fills: recentFills,
    loading,
    error,
    canTrade,
    expired,
    nearExpiry,
    renewing,
    renew,
    walletReady,
    walletLoading,
    walletFailed,
    retryWallet,
    restoreState,
    restoreStage,
    sessionOpenPending,
    refresh,
  };
}
