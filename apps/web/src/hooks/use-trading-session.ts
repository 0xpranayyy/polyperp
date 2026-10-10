'use client';

import { sessionErrorMessage } from '@/lib/polymarket/session-errors';
import { useCallback, useEffect, useState } from 'react';
import {
  getSessionMeta,
  onSessionMetaChange,
  renewPolymarketSession,
  setStoredCredentials,
} from '@/lib/polymarket/session';
import { captureException } from '@/lib/observability';
import { pushToast } from '@/lib/toast-store';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';

export type TradingSessionState = {
  connected: boolean;
  expired: boolean;
  nearExpiry: boolean;
  expiresAt: number | null;
  proxy: string | null;
  /** Polymarket account (funder) wallet this session trades as. */
  accountWallet: string | null;
  /** EOA that signs for that account. */
  signer: string | null;
  /** Deposit Wallet / Safe / Proxy / EOA classification. */
  walletType: string | null;
  canTrade: boolean;
  renewing: boolean;
  walletReady: boolean;
  walletLoading: boolean;
  walletFailed: boolean;
  renew: () => Promise<boolean>;
};

export function useTradingSession(): TradingSessionState {
  const { walletClient, walletReady, walletLoading, walletFailed, address } = usePolymarketWalletClient();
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
    if (!walletReady || !walletClient) {
      pushToast(
        walletLoading
          ? 'Wallet still connecting — try again in a moment'
          : 'Connect wallet to renew session',
        'error',
      );
      return false;
    }
    setRenewing(true);
    try {
      const session = await renewPolymarketSession(walletClient);
      const walletAddress = address ?? walletClient.account?.address;
      if (walletAddress) setStoredCredentials(session.credentials, walletAddress);
      setMeta(getSessionMeta());
      pushToast('Trading session renewed', 'success');
      return true;
    } catch (err) {
      captureException(err, { source: 'renew-session' });
      pushToast(sessionErrorMessage(err, 'Failed to renew session'), 'error');
      return false;
    } finally {
      setRenewing(false);
    }
  }, [walletClient, walletReady, walletLoading, address]);

  return {
    ...meta,
    canTrade: meta.connected && !meta.expired,
    renewing,
    walletReady,
    walletLoading,
    walletFailed,
    renew,
  };
}
