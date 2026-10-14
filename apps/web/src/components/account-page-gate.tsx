'use client';

import { Spinner } from '@/components/ui';
import { ConnectPrompt } from '@/components/connect-prompt';
import { Button } from '@/components/ui';
import { Card } from '@/components/ui';
import { usePrivy } from '@privy-io/react-auth';
import { useStore } from '@/lib/store';
import type { useAccountData } from '@/hooks/use-account-data';

type AccountState = Pick<
  ReturnType<typeof useAccountData>,
  'token' | 'loading' | 'error' | 'canTrade' | 'expired' | 'renewing' | 'renew' | 'walletReady' | 'walletLoading' | 'walletFailed' | 'refresh'
>;

function SessionSpinner({ message }: { message: string }) {
  return (
    <div className="max-w-[1200px] mx-auto px-4 py-16 flex flex-col items-center gap-4">
      <Spinner size="lg" />
      <p className="text-sm text-text-muted">{message}</p>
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
  const { token, loading, error, canTrade, expired, renewing, renew, walletReady, walletLoading, walletFailed, refresh } = state;
  const hasHydrated = useStore((s) => s._hasHydrated);
  const sessionSyncing = useStore((s) => s.sessionSyncing);
  const { authenticated, ready: privyReady } = usePrivy();

  if (!hasHydrated || !privyReady) {
    return <SessionSpinner message="Loading account…" />;
  }

  if (!token) {
    if (authenticated) {
      if (walletFailed) {
        return (
          <div className="max-w-[1200px] mx-auto px-4 py-8">
            <Card className="max-w-md mx-auto text-center py-10">
              <h2 className="text-lg font-semibold mb-2">Wallet not responding</h2>
              <p className="text-sm text-text-muted mb-6">
                Your wallet is connected, but PerpsX couldn&apos;t get a signer from it. Check your wallet app for a pending prompt, then retry.
              </p>
              <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
                Retry
              </Button>
            </Card>
          </div>
        );
      }
      if (walletLoading || !walletReady || sessionSyncing) {
        return (
          <SessionSpinner message={walletLoading ? 'Preparing wallet…' : 'Opening trading session…'} />
        );
      }
      return (
        <div className="max-w-[1200px] mx-auto px-4 py-8">
          <Card className="max-w-md mx-auto text-center py-10">
            <h2 className="text-lg font-semibold mb-2">Session not ready</h2>
            <p className="text-sm text-text-muted mb-6">
              Your wallet is connected, but the trading session could not be opened. Approve the wallet signature prompt or retry.
            </p>
            <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
              Retry
            </Button>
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
            PerpsX couldn&apos;t get a signer from your wallet. Check your wallet app for a pending prompt, then retry.
          </p>
          <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
            Retry
          </Button>
        </Card>
      </div>
    );
  }

  if (walletLoading || (!canTrade && !expired && !walletReady)) {
    return <SessionSpinner message="Connecting wallet session…" />;
  }

  if (expired || !canTrade) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-8">
        <Card className="max-w-md mx-auto text-center py-10">
          <h2 className="text-lg font-semibold mb-2">Session expired</h2>
          <p className="text-sm text-text-muted mb-6">Renew your trading session to view account data.</p>
          <Button disabled={renewing || !walletReady} onClick={() => void renew()}>
            {renewing ? 'Renewing…' : 'Renew session'}
          </Button>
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
