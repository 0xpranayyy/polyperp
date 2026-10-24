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
import { setBetaClientStatus } from '@/lib/beta-client';

/** Internal team tools use the admin wallet allowlist, not beta entitlements. */
function isAdminRoute(pathname: string | null): boolean {
  return pathname === '/admin' || pathname?.startsWith('/admin/') === true;
}

export function WalletAuthSync() {
  const { address, walletClient, walletReady, privyReady, authenticated } = usePolymarketWalletClient();
  const { token, user, loginWithWallet, logout, setSessionSyncing, walletSetupRequired } = useStore(useShallow((s) => ({ token: s.token, user: s.user, loginWithWallet: s.loginWithWallet, logout: s.logout, setSessionSyncing: s.setSessionSyncing, walletSetupRequired: s.walletSetupRequired })));
  const signing = useRef(false);
  const router = useRouter();
  const pathname = usePathname();
  const { ready: privyAuthReady, user: privyUser, getAccessToken } = usePrivy();

  useEffect(() => {
    if (!privyReady || !privyAuthReady) return;

    if (!authenticated) {
      if (token) {
        void closePolymarketSession();
        logout();
      }
      setBetaClientStatus('checking');
      void fetch('/api/beta/session', { method: 'DELETE', credentials: 'same-origin' });
      return;
    }

    if (!address) return;

    if (signing.current) return;

    (async () => {
      signing.current = true;
      try {
        const accessToken = await getAccessToken();
        if (!accessToken) throw new Error('Privy access token unavailable');
        const betaRes = await fetch('/api/beta/session', {
          method: 'POST', credentials: 'same-origin', headers: { authorization: `Bearer ${accessToken}` },
        });
        const beta = await betaRes.json().catch(() => ({}));
        if (!betaRes.ok) throw new Error(beta.error ?? 'beta_unavailable');
        if (beta.entitled) setBetaClientStatus('active');
        else if (beta.recoveryOnly) setBetaClientStatus('recovery_only');
        else {
          setBetaClientStatus('invite_required');
          // Operators may need to administer invites before they have a beta
          // entitlement. Keep /admin available; its own APIs enforce the team
          // wallet allowlist and require the separate PerpsX team sign-in.
          if (isAdminRoute(pathname)) return;
          await closePolymarketSession();
          logout();
          if (pathname !== '/invite') router.replace(`/invite${window.location.search || ''}`);
          return;
        }

        if (!walletReady || !walletClient) return;
        const sameWallet = token && user?.walletAddress?.toLowerCase() === address.toLowerCase();
        const meta = getSessionMeta();
        // Keep an unexpired key through its final hour. The indicator offers an
        // explicit renewal; login itself must not unexpectedly open a signer.
        const needsRenew = sameWallet && meta.expired;
        if (sameWallet && meta.connected && !meta.expired) {
          if (pathname === '/invite' && !beta.inviteRequired) router.replace(DEFAULT_TRADE_HREF);
          return;
        }
        // Waiting for the user to set up their Polymarket wallet (WalletSetupPrompt).
        if (walletSetupRequired) return;
        setSessionSyncing(true);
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

        if (!needsRenew && (pathname === '/' || pathname.startsWith('/auth') || (pathname === '/invite' && !beta.inviteRequired))) {
          router.push(DEFAULT_TRADE_HREF);
        }
      } catch (err) {
        if (err instanceof WalletSetupRequiredError) {
          // Not a failure: a new user needs their Polymarket wallet created first.
          useStore.getState().setWalletSetupRequired(true);
          return;
        }
        console.error('Polymarket session failed:', err);
        setBetaClientStatus('error');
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
    privyUser?.id,
    getAccessToken,
  ]);

  // Refresh the server's entitlement while the tab stays open so revocation
  // disables PerpsX actions promptly without closing the user's recovery session.
  useEffect(() => {
    if (!authenticated || !privyAuthReady || !privyUser?.id) return;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch('/api/beta/me', { credentials: 'same-origin', cache: 'no-store' });
        if (!response.ok) { setBetaClientStatus('error'); return; }
        const access = await response.json();
        if (access.recoveryOnly) {
          setBetaClientStatus('recovery_only');
          const path = window.location.pathname;
          const recoveryPage = ['/beta/recovery', '/portfolio', '/wallet', '/history', '/rewards'].includes(path);
          const redeemPage = path === '/invite' && access.inviteRequired && !access.revoked;
          if (!isAdminRoute(path) && !recoveryPage && !redeemPage) router.replace('/beta/recovery');
        } else if (access.entitled) {
          setBetaClientStatus('active');
        } else {
          setBetaClientStatus('invite_required');
          if (!isAdminRoute(window.location.pathname) && window.location.pathname !== '/invite') router.replace('/invite');
        }
      } catch { setBetaClientStatus('error'); }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [authenticated, privyAuthReady, privyUser?.id, router]);

  return null;
}
