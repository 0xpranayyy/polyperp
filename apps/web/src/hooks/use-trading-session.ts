'use client';

import { sessionErrorMessage } from '@/lib/polymarket/session-errors';
import { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react';
import {
  getSessionMeta,
  getAccountIdentity,
  getLastSessionOpenMode,
  isSessionOpenPending,
  getSessionRestoreState,
  getSessionRestoreStage,
  onSessionMetaChange,
  openPolymarketSession,
  renewPolymarketSession,
} from '@/lib/polymarket/session';
import { recordTradingSession } from '@/lib/polymarket/session-registry';
import { captureException } from '@/lib/observability';
import { pushToast } from '@/lib/toast-store';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { displayNameFor, upsertAccount } from '@/lib/accounts';
import { WalletSetupRequiredError } from '@/lib/polymarket/session';
import { SESSION_RESTORE_UI_TIMEOUT_MS, waitForSessionUi } from '@/lib/polymarket/session-restore';
import { getSessionIndicatorStatus, type SessionIndicatorStatus } from '@/lib/polymarket/session-indicator-state';
import { useRouter } from 'next/navigation';
import { requiresSessionRecovery, sessionRecoveryPath } from '@/lib/polymarket/session-errors';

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
  walletNetworkMismatch: boolean;
  identityState: 'loading' | 'connected' | 'disconnected';
  sessionSyncing: boolean;
  sessionStatus: SessionIndicatorStatus;
  retryWallet: () => void;
  restoreState: ReturnType<typeof getSessionRestoreState>;
  restoreStage: ReturnType<typeof getSessionRestoreStage>;
  sessionOpenPending: boolean;
  renew: () => Promise<boolean>;
};

export const TradingSessionContext = createContext<TradingSessionState | null>(null);

export function useTradingSession(): TradingSessionState {
  const state = useContext(TradingSessionContext);
  if (!state) throw new Error('Trading session provider missing');
  return state;
}

export function useRootTradingSession(): TradingSessionState {
  const router = useRouter();
  const { walletClient, walletReady, walletLoading, walletFailed, walletNetworkMismatch, ensurePolygonWalletClient, retryWallet, address, authenticated, privyReady } = usePolymarketWalletClient();
  const { sessionSyncing, sessionSyncingSigner, token } = useStore(useShallow((s) => ({
    sessionSyncing: s.sessionSyncing,
    sessionSyncingSigner: s.sessionSyncingSigner,
    token: s.token,
  })));
  const [meta, setMeta] = useState(() => getSessionMeta(address));
  const [restoreState, setRestoreState] = useState(() => getSessionRestoreState(address));
  const [restoreStage, setRestoreStage] = useState(() => getSessionRestoreStage(address));
  const [renewing, setRenewing] = useState(false);
  const currentAddress = useRef(address?.toLowerCase() ?? null);
  currentAddress.current = address?.toLowerCase() ?? null;
  const normalizedAddress = address?.toLowerCase() ?? null;
  const syncingCurrentWallet = sessionSyncing
    && (!sessionSyncingSigner || sessionSyncingSigner === normalizedAddress);
  const identityState: TradingSessionState['identityState'] = !privyReady || (authenticated && !address)
    ? 'loading'
    : authenticated && !!address ? 'connected' : 'disconnected';
  const connected = authenticated && !!normalizedAddress && token?.toLowerCase() === normalizedAddress
    && meta.signer?.toLowerCase() === normalizedAddress && meta.connected && !meta.expired;
  const sessionStatus = getSessionIndicatorStatus({
    hasAppSession: !!token,
    identity: identityState,
    walletLoading,
    walletFailed,
    syncInProgress: syncingCurrentWallet || isSessionOpenPending(address),
    restoreState,
    sessionConnected: connected,
    expired: meta.expired,
    nearExpiry: meta.nearExpiry,
  });

  useEffect(() => {
    const tick = () => {
      setMeta(getSessionMeta(address));
      setRestoreState(getSessionRestoreState(address));
      setRestoreStage(getSessionRestoreStage(address));
    };
    tick();
    const unsub = onSessionMetaChange(tick);
    // The root subscribes once. Re-render for the threshold transitions,
    // rather than polling independently from every account surface.
    const interval = setInterval(() => {
      const current = getSessionMeta(address);
      setMeta(old => old.expired === current.expired && old.nearExpiry === current.nearExpiry
        && old.proxy === current.proxy ? old : current);
    }, 5000);
    return () => {
      unsub();
      clearInterval(interval);
    };
  }, [address]);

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
      // This is called only by an explicit user action. Never switch chains
      // during auth hydration or background session restoration.
      const signingClient = await ensurePolygonWalletClient();
      const current = getSessionMeta(address);
      // Even an approval prompt may only need SDK access, or another tab
      // may have just authorized this account. Re-read under the signer lock.
      const shouldRestore = !current.connected && !current.expired;
      const walletAddress = address ?? walletClient.account?.address;
      const isCurrent = () => !!walletAddress && currentAddress.current === walletAddress.toLowerCase()
        && useStore.getState().token?.toLowerCase() === walletAddress.toLowerCase();
      if (!isCurrent()) return false;
      const operation = shouldRestore
        ? openPolymarketSession(signingClient, undefined, isCurrent, restoreState === 'approval_required' ? 'replace-expired' : 'authorize')
        : renewPolymarketSession(signingClient, undefined, true, false, isCurrent);
      const finish = async (session: Awaited<typeof operation>) => {
        if (!walletAddress || currentAddress.current !== walletAddress.toLowerCase()) return;
        const store = useStore.getState();
        if (store.user?.walletAddress?.toLowerCase() !== walletAddress.toLowerCase()) {
          upsertAccount(walletAddress);
          await store.loginWithWallet({
            user: {
              id: walletAddress,
              email: `${walletAddress.toLowerCase()}@wallet.polyperp`,
              displayName: displayNameFor(walletAddress),
              walletAddress,
              proxyWalletAddress: session.credentials.proxy,
              kycTier: 0,
              region: 'unspecified',
              onboardingComplete: true,
              createdAt: new Date().toISOString(),
            },
            token: walletAddress,
          });
        }
        if (currentAddress.current !== walletAddress.toLowerCase()) return;
        setMeta(getSessionMeta(walletAddress));
        const account = getAccountIdentity()?.wallet;
        if (account && getLastSessionOpenMode(walletAddress) === 'created') void recordTradingSession({
          accountWallet: String(account), proxy: session.credentials.proxy, expiresAt: session.credentials.expiresAt,
        }).catch(() => console.warn('[perps-session] recovery registry update failed'));
        pushToast(shouldRestore ? 'Trading session ready' : 'Trading session renewed', 'success');
      };
      const outcome = await waitForSessionUi(operation, SESSION_RESTORE_UI_TIMEOUT_MS, () => {
        setMeta(getSessionMeta(address));
      });
      if (outcome.status === 'timed_out') {
        // The SDK result is unknown, so keep its signer lock and disable any
        // second approval. Adopt a late success for this wallet when it settles.
        pushToast('Wallet approval is still processing. Keep PerpsX open; retry will appear when it finishes.', 'info');
        operation.then(finish).catch((error) => {
          if (currentAddress.current !== walletAddress?.toLowerCase()) return;
          captureException(error, { source: 'renew-session-late' });
          pushToast(sessionErrorMessage(error, 'Polymarket could not establish the trading session. Check your wallet connection, then retry.'), 'error');
        });
        return false;
      }
      if (outcome.status === 'failed') throw outcome.error;
      await finish(outcome.value);
      return true;
    } catch (err) {
      if (err instanceof WalletSetupRequiredError) {
        useStore.getState().setWalletSetupDismissedFor(null);
        useStore.getState().setWalletSetupRequired(true);
        return false;
      }
      captureException(err, { source: 'renew-session' });
      if (requiresSessionRecovery(err)) {
        router.push(sessionRecoveryPath(err));
      } else {
        pushToast(sessionErrorMessage(err, 'Failed to renew session'), 'error');
      }
      return false;
    } finally {
      setRenewing(false);
    }
  }, [walletClient, walletReady, walletLoading, address, restoreState, ensurePolygonWalletClient, router]);

  return {
    ...meta,
    connected,
    canTrade: connected,
    renewing,
    walletReady,
    walletLoading,
    walletFailed,
    walletNetworkMismatch,
    identityState,
    sessionSyncing: syncingCurrentWallet,
    sessionStatus,
    retryWallet,
    restoreState,
    restoreStage,
    sessionOpenPending: isSessionOpenPending(address),
    renew,
  };
}
