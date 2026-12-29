'use client';

import { sessionErrorMessage } from '@/lib/polymarket/session-errors';
import { useEffect, useRef, useState } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { useRouter, usePathname } from 'next/navigation';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import {
  openPolymarketSession,
  closePolymarketSession,
  getSessionMeta,
  getLastSessionOpenMode,
  SessionApprovalRequiredError,
  SessionRestoreUnavailableError,
  markSessionApprovalRequired,
  markSessionRestoreFailed,
  preparePolymarketSessionClient,
  getAccountIdentity,
  SESSION_RESUME_SKEW_MS,
} from '@/lib/polymarket/session';
import { recordTradingSession } from '@/lib/polymarket/session-registry';
import { captureException } from '@/lib/observability';
import { displayNameFor, upsertAccount } from '@/lib/accounts';
import { logAudit } from '@/lib/audit-log';
import { trackActivity } from '@/lib/activity-client';
import { pushToast } from '@/lib/toast-store';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { WalletSetupRequiredError } from '@/lib/polymarket/session';
import { setBetaClientStatus } from '@/lib/beta-client';
import { betaReturnPathFromLocation } from '@/lib/beta-return-path';
import { BETA_SESSION_TIMEOUT_MS, resolveSessionAccount, SESSION_RESTORE_UI_TIMEOUT_MS, waitForSessionUi } from '@/lib/polymarket/session-restore';
import { logSessionDiagnostic, maskWallet, sessionIdFingerprint } from '@/lib/polymarket/session-diagnostics';
import { clearAccountCredentials, clearSessionCredentials, loadCredentialsForSigner, loadResolvedAccount } from '@/lib/polymarket/credentials';
import { getAuthRecoveryState, getAuthSyncGateReason, getAuthSyncRouteCategory, isAuthSyncAttemptCurrent, type AuthSyncGateReason } from '@/lib/auth-recovery-state';
import { requiresSessionRecovery } from '@/lib/polymarket/session-errors';

/** Internal team tools use the admin wallet allowlist, not beta entitlements. */
function isAdminRoute(pathname: string | null): boolean {
  return pathname === '/admin' || pathname?.startsWith('/admin/') === true;
}

function logAuthSyncGateExit(input: {
  reason: AuthSyncGateReason;
  pathname: string | null;
  walletReady: boolean;
  walletClientAvailable: boolean;
  setupRequired: boolean;
  existingSessionConnected: boolean;
}) {
  logSessionDiagnostic('auth_sync_early_exit', {
    reason: input.reason,
    routeCategory: getAuthSyncRouteCategory(input.pathname),
    walletReady: input.walletReady,
    walletClientAvailable: input.walletClientAvailable,
    setupRequired: input.setupRequired,
    existingSessionConnected: input.existingSessionConnected,
  });
}

function reportSessionFailure(error: unknown, address: string, isCurrent: () => boolean, onSessionLimit: (error: unknown) => void) {
  if (!isCurrent()) return;
  if (error instanceof SessionApprovalRequiredError || error instanceof SessionRestoreUnavailableError) {
    logAudit('session.approval_required', error instanceof SessionApprovalRequiredError ? error.reason : 'Could not verify saved session; no new key was created', { wallet: address, ok: false });
    setBetaClientStatus('active');
    pushToast(error.message, error instanceof SessionApprovalRequiredError ? 'info' : 'error');
    return;
  }
  if (requiresSessionRecovery(error)) {
    markSessionRestoreFailed(address);
    setBetaClientStatus('error');
    onSessionLimit(error);
    return;
  }
  const errorType = error instanceof Error ? error.name : 'UnknownError';
  console.warn('[perps-session] late restore failed', { errorType, outcome: 'failed' });
  setBetaClientStatus('error');
  captureException(new Error('Polymarket session restore failed'), { source: 'wallet-auth-sync-late', errorType });
  pushToast(sessionErrorMessage(error, 'Could not open your trading session'), 'error');
}

export function WalletAuthSync() {
  const { address, walletClient, walletReady, walletNetworkMismatch, walletsReady, privyReady, authenticated, retryWallet } = usePolymarketWalletClient();
  const { token, user, hasHydrated, loginWithWallet, logout, setSessionSyncing, walletSetupRequired, walletSetupDismissedFor, setWalletSetupDismissedFor, authSyncPausedFor, setAuthSyncPausedFor } = useStore(useShallow((s) => ({
    token: s.token, user: s.user, hasHydrated: s._hasHydrated, loginWithWallet: s.loginWithWallet,
    logout: s.logout, setSessionSyncing: s.setSessionSyncing, walletSetupRequired: s.walletSetupRequired,
    walletSetupDismissedFor: s.walletSetupDismissedFor, setWalletSetupDismissedFor: s.setWalletSetupDismissedFor,
    authSyncPausedFor: s.authSyncPausedFor, setAuthSyncPausedFor: s.setAuthSyncPausedFor,
  })));
  const signing = useRef<string | null>(null);
  const readinessDebugLogged = useRef(false);
  const lastAuthenticatedSigner = useRef<string | null>(null);
  const [identityRevision, setIdentityRevision] = useState(0);
  const [bfcacheRevision, setBfcacheRevision] = useState(0);
  const handledBfcacheRevision = useRef(0);
  const walletClientBeforeBfcache = useRef(walletClient);
  const currentSigner = useRef<string | null>(null);
  currentSigner.current = authenticated ? address?.toLowerCase() ?? null : null;
  if (authenticated && address) lastAuthenticatedSigner.current = address.toLowerCase();
  const currentIdentity = useRef<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const { ready: privyAuthReady, user: privyUser, getAccessToken } = usePrivy();
  currentIdentity.current = privyUser?.id ?? null;

  // A BFCache-restored tab may retain a dead Perps WebSocket. Rebuild the
  // provider and run one regular saved-session restore; this never revokes a key.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || !authenticated || !address) return;
      walletClientBeforeBfcache.current = walletClient;
      setBfcacheRevision((revision) => revision + 1);
      retryWallet();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [authenticated, address, retryWallet, walletClient]);

  useEffect(() => {
    // Wait for the persisted app identity before deciding that this is a new
    // wallet session. Otherwise a hard refresh can race Zustand hydration.
    if (!privyReady || !privyAuthReady || !hasHydrated || (authenticated && (!walletsReady || !walletReady))) {
      if (authenticated && address) {
        setSessionSyncing(true, address.toLowerCase(), 'restoring_session');
        if (!readinessDebugLogged.current) {
          console.debug('[perps-session] waiting-for-privy');
          readinessDebugLogged.current = true;
        }
      }
      return;
    }
    readinessDebugLogged.current = false;
    const forceBfcacheRestore = bfcacheRevision > handledBfcacheRevision.current
      && !!walletClient && walletClient !== walletClientBeforeBfcache.current;
    if (forceBfcacheRestore) handledBfcacheRevision.current = bfcacheRevision;

    if (!authenticated) {
      if (authSyncPausedFor) setAuthSyncPausedFor(null);
      const signerToClear = user?.walletAddress ?? lastAuthenticatedSigner.current;
      if (signerToClear) void clearAccountCredentials(signerToClear).catch(() => {});
      lastAuthenticatedSigner.current = null;
      if (token) {
        void closePolymarketSession();
        logout();
      }
      setBetaClientStatus('checking');
      void fetch('/api/beta/session', { method: 'DELETE', credentials: 'same-origin' });
      return;
    }

    if (!address) return;

    const signer = address.toLowerCase();
    const identity = privyUser?.id ?? null;
    const recoveryState = getAuthRecoveryState({
      identity,
      pausedIdentity: authSyncPausedFor,
      signer,
      dismissedSigner: walletSetupDismissedFor,
      setupRequired: walletSetupRequired,
    });
    if (recoveryState === 'logout-paused') {
      setSessionSyncing(false, signer);
      return;
    }
    if (walletSetupDismissedFor && walletSetupDismissedFor !== signer) {
      setWalletSetupDismissedFor(null);
    } else if (recoveryState === 'setup-dismissed') {
      setSessionSyncing(false, signer);
      return;
    }
    if (signing.current === signer) return;

    (async () => {
      signing.current = signer;
      const isCurrentSigner = () => isAuthSyncAttemptCurrent({
        currentSigner: currentSigner.current,
        currentIdentity: currentIdentity.current,
        expectedSigner: signer,
        expectedIdentity: identity,
        pausedIdentity: useStore.getState().authSyncPausedFor,
      });
      const walletUser = (proxyWalletAddress?: string) => ({
        id: address,
        email: `${address.toLowerCase()}@wallet.polyperp`,
        displayName: displayNameFor(address),
        walletAddress: address,
        proxyWalletAddress: proxyWalletAddress ?? address,
        kycTier: 0 as const,
        region: 'unspecified',
        onboardingComplete: true,
        createdAt: new Date().toISOString(),
      });
      const completeSession = async (session: Awaited<ReturnType<typeof openPolymarketSession>>, beta: { inviteRequired?: boolean }) => {
        if (!isCurrentSigner()) return;
        setSessionSyncing(true, signer, 'finishing_sign_in');
        try {
          const resumed = getLastSessionOpenMode(address) === 'resumed';
          upsertAccount(address);
          logAudit(
            resumed ? 'session.resume' : 'session.open',
            resumed ? 'Resumed saved Polymarket session without a new signature' : 'Opened a new Polymarket trading session',
            { wallet: address },
          );
          trackActivity(address, { type: 'wallet_connected', ref: `wc:${new Date().toISOString().slice(0, 10)}` });
          await loginWithWallet({
            user: walletUser(session.credentials.proxy),
            token: address,
          });
          const account = getAccountIdentity()?.wallet;
          // Backfill the cross-device recovery registry for legacy sessions too.
          // A resumed key was verified against Polymarket above, so it is safe
          // to upsert the proxy address even when this browser did not create it.
          if (account) void recordTradingSession({
            accountWallet: String(account), proxy: session.credentials.proxy, expiresAt: session.credentials.expiresAt,
          }).catch(() => console.warn('[perps-session] recovery registry update failed'));
          if (!isCurrentSigner()) return;
          const currentPath = pathnameRef.current;
          if (currentPath === '/' || currentPath.startsWith('/auth') || (currentPath === '/invite' && !beta.inviteRequired)) {
            router.push(currentPath === '/invite' ? betaReturnPathFromLocation() : DEFAULT_TRADE_HREF);
          }
        } finally {
          // This also runs when a session resolves after the original UI wait
          // has timed out. Without it mobile users stay on "Opening session".
          setSessionSyncing(false, signer);
        }
      };
      try {
        setSessionSyncing(true, signer, 'verifying_access');
        setBetaClientStatus('checking');
        const tokenResult = await waitForSessionUi(getAccessToken(), BETA_SESSION_TIMEOUT_MS, () => {});
        if (tokenResult.status === 'timed_out') throw new Error('Privy sign-in check timed out. Reconnect and retry.');
        if (tokenResult.status === 'failed') throw tokenResult.error;
        const accessToken = tokenResult.value;
        if (!isCurrentSigner()) return;
        if (!accessToken) throw new Error('Privy access token unavailable');
        const betaRes = await fetch('/api/beta/session', {
          method: 'POST', credentials: 'same-origin', headers: { authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(BETA_SESSION_TIMEOUT_MS),
        });
        if (!isCurrentSigner()) return;
        const beta = await betaRes.json().catch(() => ({}));
        if (!betaRes.ok) throw new Error(beta.error ?? 'beta_unavailable');
        logSessionDiagnostic('beta_access_verified', {
          signer: maskWallet(address), entitled: !!beta.entitled, recoveryOnly: !!beta.recoveryOnly,
        });
        if (beta.entitled) setBetaClientStatus('active');
        else if (beta.recoveryOnly) setBetaClientStatus('recovery_only');
        else {
          setBetaClientStatus('invite_required');
          // Operators may need to administer invites before they have a beta
          // entitlement. Keep /admin available; its own APIs enforce the team
          // wallet allowlist and require the separate PerpsX team sign-in.
          if (isAdminRoute(pathnameRef.current)) {
            const routeCategory = getAuthSyncRouteCategory(pathnameRef.current);
            const reason = getAuthSyncGateReason({
              routeCategory, betaEntitled: !!beta.entitled, recoveryOnly: !!beta.recoveryOnly,
              walletClientReady: walletReady && !!walletClient, setupRequired: walletSetupRequired,
              existingSessionConnected: getSessionMeta(address).connected,
            });
            if (reason) logAuthSyncGateExit({ reason, pathname: pathnameRef.current, walletReady, walletClientAvailable: !!walletClient, setupRequired: walletSetupRequired, existingSessionConnected: getSessionMeta(address).connected });
            return;
          }
          logAuthSyncGateExit({ reason: 'beta_access_required', pathname: pathnameRef.current, walletReady, walletClientAvailable: !!walletClient, setupRequired: walletSetupRequired, existingSessionConnected: getSessionMeta(address).connected });
          await closePolymarketSession();
          logout();
          if (pathnameRef.current !== '/invite') router.replace(`/invite${window.location.search || ''}`);
          return;
        }

        // The team dashboard has its own allow-list and one-message SIWE login.
        // Do not open a separate Polymarket trading session just to administer it.
        if (isAdminRoute(pathnameRef.current)) {
          const routeCategory = getAuthSyncRouteCategory(pathnameRef.current);
          const existingSessionConnected = getSessionMeta(address).connected;
          const reason = getAuthSyncGateReason({ routeCategory, betaEntitled: !!beta.entitled, recoveryOnly: !!beta.recoveryOnly, walletClientReady: walletReady && !!walletClient, setupRequired: walletSetupRequired, existingSessionConnected });
          if (reason) logAuthSyncGateExit({ reason, pathname: pathnameRef.current, walletReady, walletClientAvailable: !!walletClient, setupRequired: walletSetupRequired, existingSessionConnected });
          return;
        }

        setSessionSyncing(true, signer, 'preparing_wallet');
        if (!walletReady || !walletClient) {
          const existingSessionConnected = getSessionMeta(address).connected;
          const reason = getAuthSyncGateReason({ routeCategory: getAuthSyncRouteCategory(pathnameRef.current), betaEntitled: !!beta.entitled, recoveryOnly: !!beta.recoveryOnly, walletClientReady: false, setupRequired: walletSetupRequired, existingSessionConnected });
          if (reason) logAuthSyncGateExit({ reason, pathname: pathnameRef.current, walletReady, walletClientAvailable: !!walletClient, setupRequired: walletSetupRequired, existingSessionConnected });
          return;
        }
        if (token && user?.walletAddress?.toLowerCase() !== signer) {
          await closePolymarketSession();
          if (user?.walletAddress) await clearAccountCredentials(user.walletAddress).catch(() => {});
          logout();
        }
        const sameWallet = token && user?.walletAddress?.toLowerCase() === address.toLowerCase();
        const meta = getSessionMeta(address);
        // Keep an unexpired key through its final hour. The indicator offers an
        // explicit renewal; login itself must not unexpectedly open a signer.
        if (sameWallet && meta.connected && !meta.expired && !forceBfcacheRestore) {
          if (pathnameRef.current === '/invite' && !beta.inviteRequired) router.replace(betaReturnPathFromLocation());
          const reason = getAuthSyncGateReason({ routeCategory: getAuthSyncRouteCategory(pathnameRef.current), betaEntitled: !!beta.entitled, recoveryOnly: !!beta.recoveryOnly, walletClientReady: true, setupRequired: walletSetupRequired, existingSessionConnected: true });
          if (reason) logAuthSyncGateExit({ reason, pathname: pathnameRef.current, walletReady, walletClientAvailable: !!walletClient, setupRequired: walletSetupRequired, existingSessionConnected: true });
          return;
        }
        // Waiting for the user to set up their Polymarket wallet (WalletSetupPrompt).
        if (walletSetupRequired) {
          const reason = getAuthSyncGateReason({ routeCategory: getAuthSyncRouteCategory(pathnameRef.current), betaEntitled: !!beta.entitled, recoveryOnly: !!beta.recoveryOnly, walletClientReady: true, setupRequired: true, existingSessionConnected: meta.connected });
          if (reason) logAuthSyncGateExit({ reason, pathname: pathnameRef.current, walletReady, walletClientAvailable: !!walletClient, setupRequired: true, existingSessionConnected: meta.connected });
          return;
        }
        setSessionSyncing(true, signer, 'restoring_session');
        const savedRecord = await loadCredentialsForSigner(address);
        // Warm the exact SecureClient that restore will use. Passing no account
        // here lets the SDK choose a Deposit Wallet, while openPolymarketSession
        // may select the signer's EOA; that mismatch creates a second client
        // and can trigger another CLOB authorization signature on first setup.
        const sessionAccount = resolveSessionAccount(address, null, loadResolvedAccount(address), savedRecord?.accountWallet);
        // Client preparation can include wallet authorization and secure-storage
        // setup. Bound the UI wait so a dismissed/stalled wallet prompt cannot
        // leave the header in "Checking session…" forever. The underlying
        // operation is observed and deduplicated by the prepared-client cache;
        // a retry can safely await that same attempt if it is still settling.
        const prepareResult = await waitForSessionUi(
          preparePolymarketSessionClient(walletClient, sessionAccount),
          SESSION_RESTORE_UI_TIMEOUT_MS,
          () => {},
        );
        if (prepareResult.status === 'timed_out') {
          throw new Error('Polymarket session client preparation timed out; check for a pending wallet prompt and retry.');
        }
        if (prepareResult.status === 'failed') throw prepareResult.error;
        const saved = savedRecord?.credentials ?? null;
        if (!saved) console.debug('[perps-session] no-creds');
        const canResumeSavedSession = !!saved && saved.expiresAt > Date.now() + SESSION_RESUME_SKEW_MS;
        if (saved && !canResumeSavedSession) {
          console.debug('[perps-session] expired');
          await clearSessionCredentials(address, savedRecord?.accountWallet ?? loadResolvedAccount(address) ?? address);
        }
        void sessionIdFingerprint(saved?.proxy).then((fingerprint) => logSessionDiagnostic('refresh_credential_snapshot', {
          signer: maskWallet(address), maker: maskWallet(loadResolvedAccount(address)),
          credentialFound: !!saved, sessionFingerprint: fingerprint,
          expiresAt: saved ? new Date(saved.expiresAt).toISOString() : null,
          expired: saved ? saved.expiresAt <= Date.now() : null,
          mappedMaker: maskWallet(loadResolvedAccount(address)),
        }));
        if (!meta.connected && !canResumeSavedSession) {
          logAuthSyncGateExit({ reason: 'saved_session_not_available', pathname: pathnameRef.current, walletReady, walletClientAvailable: !!walletClient, setupRequired: walletSetupRequired, existingSessionConnected: meta.connected });
          // Only surface approval after Privy, beta access, wallet readiness,
          // and the saved-credential lookup have all completed. Before this
          // point a missing in-memory session is merely an unresolved refresh.
          markSessionApprovalRequired(address, saved ? 'saved_credential_expired' : 'no_matching_saved_credential');
          // Do not ask mobile wallet browsers to sign from an asynchronous auth
          // effect. Establish the PerpsX identity here, then let the user start
          // the Polymarket approval from a visible button tap. Existing saved
          // sessions still resume silently above this branch.
          if (!sameWallet) {
            await loginWithWallet({ user: walletUser(), token: address });
            if (!isCurrentSigner()) return;
          }
          const currentPath = pathnameRef.current;
          if (currentPath === '/' || currentPath.startsWith('/auth') || currentPath === '/invite') {
            router.push(currentPath === '/invite' ? betaReturnPathFromLocation() : DEFAULT_TRADE_HREF);
          }
          return;
        }
        // Avoid background wallet signatures on a different active network.
        // The terminal's retry action performs an explicit Polygon switch.
        if (walletNetworkMismatch) {
          logSessionDiagnostic('auth_sync_early_exit', {
            reason: 'wallet_network_mismatch',
            routeCategory: getAuthSyncRouteCategory(pathnameRef.current),
            walletReady: true,
            walletClientAvailable: !!walletClient,
            setupRequired: walletSetupRequired,
            existingSessionConnected: meta.connected,
          });
          return;
        }
        setSessionSyncing(true, signer, 'restoring_session');
        const opening = openPolymarketSession(walletClient, undefined, isCurrentSigner);
        const outcome = await waitForSessionUi(opening, SESSION_RESTORE_UI_TIMEOUT_MS, () => {
          setSessionSyncing(false, signer);
        });
        if (outcome.status === 'timed_out') {
          console.warn('[perps-session] waiting continues in the background', {
            wallet: `${signer.slice(0, 6)}…${signer.slice(-4)}`,
            outcome: 'timed_out_still_pending',
          });
          opening.then((session) => completeSession(session, beta)).catch((error) => reportSessionFailure(
            error,
            address,
            isCurrentSigner,
            (error) => router.replace(`/beta/recovery?reason=${error instanceof Error && error.name === 'SessionRegistrationRejectedError' ? 'session_rejected' : 'session_limit'}`),
          ));
          return;
        }
        if (outcome.status === 'failed') throw outcome.error;
        await completeSession(outcome.value, beta);
      } catch (err) {
        if (!isCurrentSigner()) return;
        if (err instanceof WalletSetupRequiredError) {
          // Not a failure: a new user needs their Polymarket wallet created first.
          useStore.getState().setWalletSetupRequired(true);
          return;
        }
        if (err instanceof SessionApprovalRequiredError || err instanceof SessionRestoreUnavailableError) {
          logAudit('session.approval_required', err instanceof SessionApprovalRequiredError ? err.reason : 'Could not verify saved session; no new key was created', { wallet: address, ok: false });
          setBetaClientStatus('active');
          pushToast(err.message, err instanceof SessionApprovalRequiredError ? 'info' : 'error');
          return;
        }
        if (requiresSessionRecovery(err)) {
          markSessionRestoreFailed(address);
          setBetaClientStatus('error');
          router.replace(`/beta/recovery?reason=${err instanceof Error && err.name === 'SessionRegistrationRejectedError' ? 'session_rejected' : 'session_limit'}`);
          return;
        }
        const errorType = err instanceof Error ? err.name : 'UnknownError';
        const errorStatus = err && typeof err === 'object' && 'status' in err ? Number((err as { status?: unknown }).status) : undefined;
        const errorCode = err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
          ? (err as { code: string }).code.slice(0, 80)
          : undefined;
        markSessionRestoreFailed(address);
        console.warn('[perps-session] auth sync failed', { errorType, status: errorStatus, code: errorCode, outcome: 'failed' });
        setBetaClientStatus('error');
        captureException(new Error('PerpsX authentication or session restoration failed'), { source: 'wallet-auth-sync', errorType, status: errorStatus, code: errorCode });
        pushToast(
          sessionErrorMessage(err, 'Could not open your trading session'),
          'error',
        );
      } finally {
        if (signing.current === signer) {
          signing.current = null;
          if (currentSigner.current === signer && currentIdentity.current !== identity) {
            setIdentityRevision((revision) => revision + 1);
          }
        }
        setSessionSyncing(false, signer);
      }
    })();
  }, [
    authenticated,
    address,
    walletClient,
    walletReady,
    walletNetworkMismatch,
    walletsReady,
    token,
    user,
    hasHydrated,
    loginWithWallet,
    logout,
    setSessionSyncing,
    walletSetupRequired,
    walletSetupDismissedFor,
    setWalletSetupDismissedFor,
    authSyncPausedFor,
    setAuthSyncPausedFor,
    router,
    privyReady,
    privyAuthReady,
    privyUser?.id,
    getAccessToken,
    identityRevision,
    bfcacheRevision,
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
