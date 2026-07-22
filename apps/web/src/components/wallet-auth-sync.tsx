'use client';

import { useEffect, useRef } from 'react';
import { useAccount, useDisconnect, useWalletClient } from 'wagmi';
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

export function WalletAuthSync() {
  const { address, isConnected } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { disconnect } = useDisconnect();
  const { token, user, loginWithWallet, logout } = useStore();
  const signing = useRef(false);
  const router = useRouter();
  const pathname = usePathname();
  const { ready: privyReady } = usePrivy();

  useEffect(() => {
    if (!privyReady) return;

    if (!isConnected || !address || !walletClient) {
      if (token) {
        void closePolymarketSession();
        setStoredCredentials(null);
        logout();
      }
      return;
    }

    const sameWallet = token && user?.walletAddress?.toLowerCase() === address.toLowerCase();
    const meta = getSessionMeta();
    const needsRenew = sameWallet && (meta.expired || meta.nearExpiry);
    const needsReopen = sameWallet && !meta.connected && !meta.expired;

    if (sameWallet && !needsRenew && !needsReopen) return;
    if (signing.current) return;

    (async () => {
      signing.current = true;
      try {
        const session = needsRenew
          ? await renewPolymarketSession(walletClient)
          : await openPolymarketSession(walletClient, getStoredCredentials(address) ?? undefined);
        setStoredCredentials(session.credentials, address);
        upsertAccount(address);
        logAudit(needsRenew ? 'session.renew' : 'session.open', `Session ${needsRenew ? 'renewed' : 'opened'}`, { wallet: address });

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

        if (!needsRenew && !needsReopen && !pathname.startsWith('/onboarding') && !pathname.startsWith('/wallet')) {
          router.push('/markets');
        }
      } catch (err) {
        console.error('Polymarket session failed:', err);
        captureException(err, { source: 'wallet-auth-sync' });
        if (!needsRenew && !needsReopen) disconnect();
      } finally {
        signing.current = false;
      }
    })();
  }, [isConnected, address, walletClient, token, user, disconnect, loginWithWallet, logout, router, pathname, privyReady]);

  return null;
}
