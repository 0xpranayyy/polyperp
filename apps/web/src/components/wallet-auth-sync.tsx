'use client';

import { useEffect, useRef } from 'react';
import { useDisconnect } from 'wagmi';
import { usePrivy } from '@privy-io/react-auth';
import { useRouter, usePathname } from 'next/navigation';
import { useStore } from '@/lib/store';
import {
  openPolymarketSession,
  closePolymarketSession,
  getStoredCredentials,
  setStoredCredentials,
  getSessionMeta,
  renewPolymarketSession,
} from '@/lib/polymarket/session';
import { captureException } from '@/lib/observability';
import { upsertAccount } from '@/lib/accounts';
import { logAudit } from '@/lib/audit-log';
import { pushToast } from '@/lib/toast-store';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { DEFAULT_TRADE_HREF } from '@/lib/config';

export function WalletAuthSync() {
  const { address, isConnected, walletClient, walletReady, privyReady } = usePolymarketWalletClient();
  const { disconnect } = useDisconnect();
  const { token, user, loginWithWallet, logout } = useStore();
  const signing = useRef(false);
  const router = useRouter();
  const pathname = usePathname();
  const { ready: privyAuthReady } = usePrivy();

  useEffect(() => {
    if (!privyReady || !privyAuthReady) return;

    // Only log out when the wallet is actually disconnected — not while the client is loading
    if (!isConnected || !address) {
      if (token) {
        void closePolymarketSession();
        setStoredCredentials(null);
        logout();
      }
      return;
    }

    if (!walletReady || !walletClient) return;

    const sameWallet = token && user?.walletAddress?.toLowerCase() === address.toLowerCase();
    const meta = getSessionMeta();
    const needsRenew = sameWallet && (meta.expired || meta.nearExpiry);

    if (sameWallet && meta.connected && !meta.expired && !meta.nearExpiry) return;
    if (signing.current) return;

    (async () => {
      signing.current = true;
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

        await loginWithWallet({
          user: {
            id: address,
            email: `${address.toLowerCase()}@wallet.polyperp`,
            displayName: `${address.slice(0, 6)}…${address.slice(-4)}`,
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
        console.error('Polymarket session failed:', err);
        captureException(err, { source: 'wallet-auth-sync' });
        pushToast(
          err instanceof Error ? err.message : 'Could not open Polymarket Perps session',
          'error',
        );
        if (!sameWallet) disconnect();
      } finally {
        signing.current = false;
      }
    })();
  }, [
    isConnected,
    address,
    walletClient,
    walletReady,
    token,
    user,
    disconnect,
    loginWithWallet,
    logout,
    router,
    pathname,
    privyReady,
    privyAuthReady,
  ]);

  return null;
}
