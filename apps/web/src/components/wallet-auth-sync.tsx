'use client';

import { sessionErrorMessage } from '@/lib/polymarket/session-errors';
import { useEffect, useRef } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { useRouter, usePathname } from 'next/navigation';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import {
  openPolymarketSession,
  closePolymarketSession,
  getStoredCredentials,
  setStoredCredentials,
  getSessionMeta,
  renewPolymarketSession,
} from '@/lib/polymarket/session';
import { captureException } from '@/lib/observability';
import { displayNameFor, upsertAccount } from '@/lib/accounts';
import { logAudit } from '@/lib/audit-log';
import { trackActivity } from '@/lib/activity-client';
import { pushToast } from '@/lib/toast-store';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { WalletSetupRequiredError } from '@/lib/polymarket/session';

export function WalletAuthSync() {
  const { address, walletClient, walletReady, privyReady, authenticated } = usePolymarketWalletClient();
  const { token, user, loginWithWallet, logout, setSessionSyncing, walletSetupRequired } = useStore(useShallow((s) => ({ token: s.token, user: s.user, loginWithWallet: s.loginWithWallet, logout: s.logout, setSessionSyncing: s.setSessionSyncing, walletSetupRequired: s.walletSetupRequired })));
  const signing = useRef(false);
  const router = useRouter();
  const pathname = usePathname();
  const { ready: privyAuthReady } = usePrivy();

  useEffect(() => {
    if (!privyReady || !privyAuthReady) return;

    if (!authenticated) {
      if (token) {
        void closePolymarketSession();
        setStoredCredentials(null);
        logout();
      }
      return;
    }

    if (!address) return;

    if (!walletReady || !walletClient) return;

    const sameWallet = token && user?.walletAddress?.toLowerCase() === address.toLowerCase();
    const meta = getSessionMeta();
    const needsRenew = sameWallet && (meta.expired || meta.nearExpiry);

    if (sameWallet && meta.connected && !meta.expired && !meta.nearExpiry) return;
    if (signing.current) return;
    // Waiting for the user to set up their Polymarket wallet (WalletSetupPrompt).
    if (walletSetupRequired) return;

    (async () => {
      signing.current = true;
      setSessionSyncing(true);
      try {
        const session = needsRenew
          ? await renewPolymarketSession(walletClient)
          : await openPolymarketSession(walletClient, getStoredCredentials(address) ?? undefined);
        setStoredCredentials(session.credentials, address);
        upsertAccount(address);
        logAudit(
          needsRenew ? 'session.renew' : 'session.open',
          `Session ${needsRenew ? 'renewed' : 'opened'}`,
          { wallet: address },
        );
        // Counted once per wallet per day.
        trackActivity(address, { type: 'wallet_connected', ref: `wc:${new Date().toISOString().slice(0, 10)}` });

        await loginWithWallet({
          user: {
            id: address,
            email: `${address.toLowerCase()}@wallet.polyperp`,
            displayName: displayNameFor(address),
            walletAddress: address,
            proxyWalletAddress: session.credentials.proxy,
            kycTier: 0,
            region: 'unspecified',
            onboardingComplete: true,
            createdAt: new Date().toISOString(),
          },
          token: address,
        });

        if (!needsRenew && (pathname === '/' || pathname.startsWith('/auth'))) {
          router.push(DEFAULT_TRADE_HREF);
        }
      } catch (err) {
        if (err instanceof WalletSetupRequiredError) {
          // Not a failure: a new user needs their Polymarket wallet created first.
          useStore.getState().setWalletSetupRequired(true);
          return;
        }
        console.error('Polymarket session failed:', err);
        captureException(err, { source: 'wallet-auth-sync' });
        pushToast(
          sessionErrorMessage(err, 'Could not open your trading session'),
          'error',
        );
      } finally {
        signing.current = false;
        setSessionSyncing(false);
      }
    })();
  }, [
    authenticated,
    address,
    walletClient,
    walletReady,
    token,
    user,
    loginWithWallet,
    logout,
    setSessionSyncing,
    walletSetupRequired,
    router,
    pathname,
    privyReady,
    privyAuthReady,
  ]);

  return null;
}
