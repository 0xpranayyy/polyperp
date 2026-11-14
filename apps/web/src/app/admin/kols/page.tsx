'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { Button, Card, PageHeader, Skeleton } from '@/components/ui';
import { AdminErrorBoundary } from '@/components/admin/admin-error-boundary';
import { KolCampaignsPanel } from '@/components/admin/kol-campaigns';
import { useCloudSync } from '@/lib/cloud-sync';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { usePrivy } from '@privy-io/react-auth';
import { pushToast } from '@/lib/toast-store';

type Access = { address: string; role: 'operator' | 'viewer' };
type AccessState = 'loading' | 'ok' | 'sign-in' | 'forbidden' | 'off' | 'error';

/** Dedicated operator workspace; data and authorization remain on the existing admin APIs. */
export default function AdminKolsPage() {
  const [access, setAccess] = useState<Access | null>(null);
  const [state, setState] = useState<AccessState>('loading');
  const [busy, setBusy] = useState(false);
  const { walletClient, address, authenticated, walletFailed, retryWallet } = usePolymarketWalletClient();
  const { login } = usePrivy();

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/summary', { cache: 'no-store', credentials: 'same-origin' });
      if (response.status === 401) { setState('sign-in'); return; }
      if (response.status === 403) { setState('forbidden'); return; }
      if (response.status === 404) { setState('off'); return; }
      if (!response.ok) { setState('error'); return; }
      const result = await response.json() as Access;
      setAccess(result);
      setState('ok');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const signIn = async () => {
    if (!walletClient || !address) return;
    setBusy(true);
    try {
      await useCloudSync.getState().signIn(walletClient, address);
      await load();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Team sign-in failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    try { await login(); }
    catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (!/cancel|reject|denied/i.test(message)) pushToast('Wallet connection could not start. Please try again.', 'error');
    }
  };

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 pb-16 pt-5 sm:px-6 sm:pt-8">
      <Link href="/admin" className="inline-flex items-center gap-2 text-xs text-text-muted transition-colors hover:text-white">
        <ArrowLeft size={14} aria-hidden="true" /> Team dashboard
      </Link>
      <PageHeader
        eyebrow="Operator workspace"
        title="KOL campaigns"
        description="Manage creator links and review attributed onboarding and activity with each metric’s source and coverage visible."
        actions={<Button variant="ghost" size="sm" onClick={() => void load()}><RefreshCw size={14} aria-hidden="true" />Refresh access</Button>}
      />

      {state === 'loading' && <Skeleton className="h-48 w-full" />}
      {state === 'off' && <Card><p className="text-sm text-text-muted">The team dashboard is not enabled for this deployment.</p></Card>}
      {state === 'forbidden' && <Card><p className="text-sm text-text-muted">This wallet is not on the PerpsX team allowlist.</p></Card>}
      {state === 'error' && <Card className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-text-muted">Could not verify team access.</p><Button size="sm" variant="secondary" onClick={() => void load()}>Retry</Button></Card>}
      {state === 'sign-in' && (
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium">Operator sign-in required</p>
            <p className="mt-1 text-sm text-text-muted">Connect the allowlisted team wallet and sign the existing team access message. No transaction is needed.</p>
          </div>
          {!authenticated ? <Button size="sm" onClick={() => void connect()}>Connect team wallet</Button>
            : walletFailed ? <Button size="sm" variant="secondary" onClick={() => void retryWallet()}>Retry wallet</Button>
              : walletClient ? <Button size="sm" loading={busy} onClick={() => void signIn()}>Sign in as operator</Button>
                : <span role="status" className="text-xs text-text-muted">Preparing wallet signer…</span>}
        </Card>
      )}
      {state === 'ok' && access && (access.role === 'operator'
        ? <AdminErrorBoundary><KolCampaignsPanel role="operator" /></AdminErrorBoundary>
        : <Card><p className="text-sm text-text-muted">KOL campaigns and referred-account details are restricted to operator wallets.</p></Card>)}
    </main>
  );
}
