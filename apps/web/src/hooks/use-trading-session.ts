'use client';

import { useCallback, useEffect, useState } from 'react';
import { useWalletClient } from 'wagmi';
import {
  getSessionMeta,
  onSessionMetaChange,
  renewPolymarketSession,
  setStoredCredentials,
} from '@/lib/polymarket/session';
import { captureException } from '@/lib/observability';
import { pushToast } from '@/lib/toast-store';

export type TradingSessionState = {
  connected: boolean;
  expired: boolean;
  nearExpiry: boolean;
  expiresAt: number | null;
  proxy: string | null;
  /** True when session is usable for place/cancel/deposit */
  canTrade: boolean;
  renewing: boolean;
  renew: () => Promise<boolean>;
};

export function useTradingSession(): TradingSessionState {
  const { data: walletClient } = useWalletClient();
  const [meta, setMeta] = useState(() => getSessionMeta());
  const [renewing, setRenewing] = useState(false);

  useEffect(() => {
    const tick = () => setMeta(getSessionMeta());
    tick();
    const unsub = onSessionMetaChange(tick);
    const interval = setInterval(tick, 5000);
    return () => {
      unsub();
      clearInterval(interval);
    };
  }, []);

  const renew = useCallback(async () => {
    if (!walletClient) {
      pushToast('Connect wallet to renew session', 'error');
      return false;
    }
    setRenewing(true);
    try {
      const session = await renewPolymarketSession(walletClient);
      const address = walletClient.account?.address;
      if (address) setStoredCredentials(session.credentials, address);
      setMeta(getSessionMeta());
      pushToast('Perps session renewed', 'success');
      return true;
    } catch (err) {
      captureException(err, { source: 'renew-session' });
      pushToast(err instanceof Error ? err.message : 'Failed to renew session', 'error');
      return false;
    } finally {
      setRenewing(false);
    }
  }, [walletClient]);

  return {
    ...meta,
    canTrade: meta.connected && !meta.expired,
    renewing,
    renew,
  };
}
