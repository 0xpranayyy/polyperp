'use client';

import { Spinner } from '@/components/ui';
import { ConnectPrompt } from '@/components/connect-prompt';
import { Button } from '@/components/ui';
import { Card } from '@/components/ui';
import { usePrivy } from '@privy-io/react-auth';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useBetaClientStatus } from '@/lib/beta-client';
import { useStore } from '@/lib/store';
import type { useAccountData } from '@/hooks/use-account-data';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';

type AccountState = Pick<
  ReturnType<typeof useAccountData>,
  'token' | 'loading' | 'error' | 'canTrade' | 'expired' | 'renewing' | 'renew' | 'walletReady' | 'walletLoading' | 'walletFailed' | 'retryWallet' | 'restoreState' | 'restoreStage' | 'sessionOpenPending' | 'refresh'
>;

function SessionSpinner({ message, detail }: { message: string; detail?: string }) {
  return (
    <div className="max-w-[1200px] mx-auto px-4 py-16 flex flex-col items-center gap-4">
      <Spinner size="lg" />
      <p className="text-sm text-text-muted">{message}</p>
      {detail && <p className="max-w-sm text-center text-xs leading-5 text-text-dim">{detail}</p>}
    </div>
  );
}

export function AccountPageGate({
  state,
  children,
  connectTitle,
  connectDescription,
}: {
  state: AccountState;
  children: React.ReactNode;
  /** What connecting unlocks on this page, shown to signed-out visitors. */
  connectTitle?: string;
  connectDescription?: string;
}) {
  const { token, loading, error, canTrade, expired, renewing, renew, walletReady, walletLoading, walletFailed, retryWallet, restoreState, restoreStage, sessionOpenPending, refresh } = state;
  const hasHydrated = useStore((s) => s._hasHydrated);
  const { address } = usePolymarketWalletClient();
  const sessionSyncing = useStore((s) => s.sessionSyncing && s.sessionSyncingSigner === address?.toLowerCase());
  const sessionSyncStage = useStore((s) => s.sessionSyncingSigner === address?.toLowerCase() ? s.sessionSyncStage : null);
  const { authenticated, ready: privyReady } = usePrivy();
  const betaStatus = useBetaClientStatus();
  const [readyTimedOut, setReadyTimedOut] = useState(false);

  useEffect(() => {
    if (hasHydrated && privyReady) {
      setReadyTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setReadyTimedOut(true), 8_000);
    return () => clearTimeout(timer);
  }, [hasHydrated, privyReady]);

  if (!hasHydrated || !privyReady) {
    if (readyTimedOut) {
      return (
        <div className="max-w-[1200px] mx-auto px-4 py-8">
          <Card className="max-w-md mx-auto text-center py-10">
            <h2 className="text-lg font-semibold mb-2">Wallet connection is taking longer than usual</h2>
            <p className="text-sm text-text-muted mb-6">PerpsX could not finish loading your wallet session. Retry the connection; no new trading approval has been requested.</p>
            <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>Retry connection</Button>
          </Card>
        </div>
      );
    }
    return <SessionSpinner message="Loading account…" />;
  }

  if (!token && authenticated && betaStatus === 'error') {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-8">
        <Card className="max-w-md mx-auto text-center py-10">
          <h2 className="text-lg font-semibold mb-2">Could not verify PerpsX access</h2>
          <p className="text-sm text-text-muted mb-6">Your invite status could not be checked. Retry the access check; PerpsX will verify your invite before opening a trading session.</p>
          <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>Retry access check</Button>
        </Card>
      </div>
    );
  }

  if (restoreState === 'timed_out') {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-8">
        <Card className="max-w-md mx-auto text-center py-10">
          <h2 className="text-lg font-semibold mb-2">Polymarket is taking longer than usual</h2>
          <p className="text-sm text-text-muted mb-6">
            {sessionOpenPending
              ? `Current step: ${restoreStage === 'account_lookup' ? 'checking your Polymarket account' : restoreStage === 'credential_check' ? 'checking your saved approval' : restoreStage === 'waiting_for_another_tab' ? 'waiting for another PerpsX tab' : restoreStage === 'polymarket' ? 'waiting for Polymarket' : 'preparing your session'}. The original check is still running. PerpsX will not start a second session or ask you to sign again. Check your wallet for a pending request.`
              : 'The session check stopped responding. Retry the check; your saved approval will be reused if Polymarket still accepts it.'}
          </p>
          <Button disabled={sessionOpenPending || renewing || !walletReady} onClick={() => void renew()}>
            {sessionOpenPending ? 'Session check still running…' : renewing ? 'Checking…' : 'Retry session check'}
          </Button>
        </Card>
      </div>
    );
  }

  if (!token) {
    if (authenticated) {
      if (walletFailed) {
        return (
          <div className="max-w-[1200px] mx-auto px-4 py-8">
            <Card className="max-w-md mx-auto text-center py-10">
              <h2 className="text-lg font-semibold mb-2">Wallet not responding</h2>
              <p className="text-sm text-text-muted mb-6">
                PerpsX could not reconnect to the wallet browser. Return to the wallet app, keep this page open, then retry the connection.
              </p>
              <Button variant="secondary" size="sm" onClick={retryWallet}>
                Retry
              </Button>
            </Card>
          </div>
        );
      }
      if (walletLoading || !walletReady || sessionSyncing) {
        return (
          <SessionSpinner
            message={walletLoading || sessionSyncStage === 'preparing_wallet'
              ? 'Preparing wallet…'
              : sessionSyncStage === 'verifying_access'
                ? 'Checking PerpsX access…'
                : sessionSyncStage === 'restoring_session'
                  ? 'Restoring Polymarket session…'
                  : sessionSyncStage === 'finishing_sign_in'
                    ? 'Finishing sign-in…'
                    : 'Preparing trading session…'}
            detail={walletLoading
              ? 'Reconnecting to your wallet provider. No network switch or trading approval is requested during this step.'
              : sessionSyncStage === 'verifying_access'
                ? 'Your invite access is checked before PerpsX restores or opens a trading session.'
                : sessionSyncStage === 'restoring_session'
                  ? 'Checking your saved Polymarket approval. A new signature is requested only if the saved approval cannot be used.'
                  : sessionSyncStage === 'finishing_sign_in'
                    ? 'Your PerpsX sign-in is ready. Account data will load separately and will not block session controls.'
                    : 'When your wallet is ready, tap Approve trading session. The signature authorizes a 7-day session for Polymarket Perps orders and does not move funds.'}
          />
        );
      }
      return (
        <div className="max-w-[1200px] mx-auto px-4 py-8">
          <Card className="max-w-md mx-auto text-center py-10">
            <h2 className="text-lg font-semibold mb-2">{restoreState === 'failed' ? 'Session check unavailable' : 'Session not ready'}</h2>
            <p className="text-sm text-text-muted mb-6">
              {restoreState === 'failed'
                ? 'PerpsX could not verify the saved session. Retry the check; if Polymarket needs a new approval, your wallet will ask only after you tap below.'
                : 'Approve a 7-day Polymarket trading session to view account data and place or cancel orders. The signature does not move funds.'}
            </p>
            <Button variant="secondary" size="sm" disabled={renewing || !walletReady} onClick={() => void renew()}>
              {renewing ? 'Working…' : restoreState === 'failed' ? 'Retry session check' : 'Approve trading session'}
            </Button>
            {restoreState === 'failed' && <Link href="/settings?tab=privacy" className="mt-4 inline-block text-sm text-text-muted underline underline-offset-4 hover:text-white">Review PerpsX sessions on this or another device</Link>}
          </Card>
        </div>
      );
    }
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-8">
        <ConnectPrompt title={connectTitle} description={connectDescription} />
      </div>
    );
  }

  if (walletFailed) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-8">
        <Card className="max-w-md mx-auto text-center py-10">
          <h2 className="text-lg font-semibold mb-2">Wallet not responding</h2>
          <p className="text-sm text-text-muted mb-6">
            PerpsX could not reconnect to your wallet browser. Return to the wallet app, keep this page open, then retry the connection.
          </p>
          <Button variant="secondary" size="sm" onClick={retryWallet}>
            Retry
          </Button>
        </Card>
      </div>
    );
  }

  if (walletLoading || (!canTrade && !expired && !walletReady)) {
    return <SessionSpinner message="Connecting wallet session…" />;
  }

  if (sessionSyncing) return <SessionSpinner message="Checking access and restoring your Polymarket session…" />;

  if (restoreState === 'restoring') return <SessionSpinner message="Restoring your approved Polymarket session…" />;

  if (expired || !canTrade) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-8">
        <Card className="max-w-md mx-auto text-center py-10">
          <h2 className="text-lg font-semibold mb-2">{restoreState === 'failed' ? 'Session check unavailable' : expired ? 'Session expired' : 'Trading approval needed'}</h2>
          <p className="text-sm text-text-muted mb-6">
            {restoreState === 'failed'
              ? 'PerpsX could not verify the saved session. Retry the check; it will not request a new approval unless Polymarket confirms the saved one is no longer valid.'
              : 'Approve a 7-day Polymarket trading session to view account data and place or cancel orders. This signature does not move funds.'}
          </p>
          <Button disabled={renewing || sessionOpenPending || !walletReady} onClick={() => void renew()}>
            {renewing ? 'Checking…' : restoreState === 'failed' ? 'Retry session check' : 'Approve trading session'}
          </Button>
          {restoreState === 'failed' && <Link href="/settings?tab=privacy" className="mt-4 inline-block text-sm text-text-muted underline underline-offset-4 hover:text-white">Review PerpsX sessions on this or another device</Link>}
        </Card>
      </div>
    );
  }

  if (loading && !error) {
    return <SessionSpinner message="Loading account…" />;
  }

  if (error) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-8">
        <Card className="max-w-md mx-auto text-center py-10 border-red/30">
          <p className="text-sm text-red mb-4">{error}</p>
          <Button variant="secondary" size="sm" onClick={() => void refresh()}>
            Retry
          </Button>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
