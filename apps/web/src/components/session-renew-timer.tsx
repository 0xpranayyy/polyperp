'use client';

import { useEffect, useRef } from 'react';
import {
  getSessionMeta,
  renewPolymarketSession,
  setStoredCredentials,
} from '@/lib/polymarket/session';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { useStore } from '@/lib/store';
import { captureException } from '@/lib/observability';
import { logAudit } from '@/lib/audit-log';

const CHECK_MS = 60_000;

/** Proactively renews the Polymarket session before expiry while the app is open. */
export function SessionRenewTimer() {
  const { walletClient, walletReady, address } = usePolymarketWalletClient();
  const token = useStore((s) => s.token);
  const renewing = useRef(false);

  useEffect(() => {
    if (!token || !walletReady || !walletClient) return;

    const tick = async () => {
      const meta = getSessionMeta();
      if (!meta.connected || meta.expired || !meta.nearExpiry) return;
      if (renewing.current) return;

      renewing.current = true;
      try {
        const session = await renewPolymarketSession(walletClient);
        const walletAddress = address ?? walletClient.account?.address;
        if (walletAddress) setStoredCredentials(session.credentials, walletAddress);
        logAudit('session.auto_renew', 'Session auto-renewed', { wallet: walletAddress ?? token });
      } catch (err) {
        captureException(err, { source: 'session-auto-renew' });
      } finally {
        renewing.current = false;
      }
    };

    const interval = setInterval(() => { void tick(); }, CHECK_MS);
    void tick();
    return () => clearInterval(interval);
  }, [token, walletClient, walletReady, address]);

  return null;
}
