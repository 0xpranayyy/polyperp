'use client';

import { useState } from 'react';
import { useCloudSync } from '@/lib/cloud-sync';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Settings → Privacy: turn cross-device sync on or off and delete synced data. */
export function CloudSyncSettings() {
  const { status, address, lastSyncedAt, error } = useCloudSync();
  const { walletClient, address: connected } = usePolymarketWalletClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (status === 'unavailable' || status === 'unknown') {
    return <p className="text-xs leading-relaxed text-text-muted">{status === 'unknown' ? 'Checking…' : 'Sync is not available on this deployment. Drawings, alerts and indicators stay on this device.'}</p>;
  }

  const run = async (label: string, fn: () => Promise<void>, done?: string) => {
    setBusy(label);
    try { await fn(); if (done) pushToast(done, 'success'); }
    catch (e) {
      const msg = e instanceof Error ? e.message : 'Sync failed';
      pushToast(/reject|denied|cancel/i.test(msg) ? 'Sign-in cancelled' : msg, 'error');
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-text-muted">
        Keep chart drawings, price alerts and indicator choices the same on every device where you sign in with this wallet. They are stored on the PerpsX server under your wallet address. Trading credentials and keys are never synced.
      </p>
      {status === 'on' && address ? (
        <>
          <p className="text-sm">
            <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-green align-middle" aria-hidden="true" />
            On for <span className="font-data">{short(address)}</span>
            {lastSyncedAt && <span className="text-text-dim"> · synced {new Date(lastSyncedAt).toLocaleTimeString()}</span>}
          </p>
          {connected && connected.toLowerCase() !== address.toLowerCase() && (
            <p className="text-xs text-amber-300">The connected wallet ({short(connected)}) is different from the synced one.</p>
          )}
          {error && <p className="text-xs text-red">Last sync failed: {error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" loading={busy === 'sync'} onClick={() => void run('sync', () => useCloudSync.getState().syncNow(), 'Synced')}>Sync now</Button>
            <Button size="sm" variant="ghost" loading={busy === 'out'} onClick={() => void run('out', () => useCloudSync.getState().signOut())}>Turn off on this device</Button>
            {confirmDelete ? (
              <>
                <Button size="sm" variant="danger" loading={busy === 'del'} onClick={() => void run('del', async () => { await useCloudSync.getState().deleteRemote(); setConfirmDelete(false); }, 'Synced data deleted from the server')}>Delete from server</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>Delete synced data</Button>
            )}
          </div>
          <p className="text-[11px] text-text-dim">Deleting removes the server copy only; this device keeps its own.</p>
        </>
      ) : (
        <>
          {status === 'error' && error && <p className="text-xs text-red">{error}</p>}
          <Button size="sm" disabled={!walletClient || !connected} loading={busy === 'in'}
            onClick={() => void run('in', () => useCloudSync.getState().signIn(walletClient!, connected!), 'Sync is on')}>
            {connected ? 'Turn on sync' : 'Connect a wallet to sync'}
          </Button>
          <p className="text-[11px] text-text-dim">One wallet signature to sign in. No transaction, no gas. Uses the same sign-in as Rewards.</p>
        </>
      )}
    </div>
  );
}
