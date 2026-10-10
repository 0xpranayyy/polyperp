'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Check, RefreshCw, X } from 'lucide-react';
import { useCloudSync } from '@/lib/cloud-sync';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { fmtUsd } from '@/lib/format-market';
import { Button, Card, PageHeader, Skeleton } from '@/components/ui';

interface Summary {
  address: string;
  ops: { tradingPaused: boolean; walletSetupPaused: boolean; notice: string | null };
  config: { key: string; label: string; ok: boolean }[];
  markets: { count: number; volume24h: number; openInterest: number; closeOnly: number } | null;
  db: { rewardsAccounts: number; newAccounts7d: number; activeTraders7d: number; reportedVolume7d: number; syncWallets: number } | null;
  generatedAt: number;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="px-4 py-3.5">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="mt-1 font-data text-lg font-semibold tabular-nums">{value}</dd>
      {sub && <dd className="text-[11px] text-text-dim">{sub}</dd>}
    </div>
  );
}

/** Internal team dashboard. Not linked from the app; access is by wallet allow-list. */
export default function AdminPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'sign-in' | 'forbidden' | 'off' | 'error'>('loading');
  const { walletClient, address } = usePolymarketWalletClient();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    const res = await fetch('/api/admin/summary', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (!res) { setState('error'); return; }
    if (res.status === 401) { setState('sign-in'); return; }
    if (res.status === 403) { setState('forbidden'); return; }
    if (res.status === 404) { setState('off'); return; }
    if (!res.ok) { setState('error'); return; }
    setData(await res.json());
    setState('ok');
  }, []);
  useEffect(() => { void load(); }, [load]);

  const signIn = async () => {
    if (!walletClient || !address) return;
    setBusy(true);
    try { await useCloudSync.getState().signIn(walletClient, address); await load(); } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-16 pt-5 sm:pt-8">
      <PageHeader title="Team dashboard" description="Operational status and platform numbers. Internal only."
        actions={state === 'ok' ? <Button variant="ghost" size="sm" onClick={() => void load()}><RefreshCw aria-hidden="true" size={14} />Refresh</Button> : undefined} />

      {state === 'loading' && <Skeleton className="h-48 w-full" />}
      {state === 'off' && <Card><p className="text-sm text-text-muted">The dashboard is off. Set ADMIN_ADDRESSES on the server to enable it.</p></Card>}
      {state === 'forbidden' && <Card><p className="text-sm text-text-muted">This wallet is not on the team list.</p></Card>}
      {state === 'error' && <Card><p className="text-sm text-text-muted">Could not load the dashboard. <button className="underline" onClick={() => void load()}>Retry</button></p></Card>}
      {state === 'sign-in' && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-muted">Sign in with a team wallet (one signature, no transaction).</p>
          <Button size="sm" loading={busy} disabled={!walletClient} onClick={() => void signIn()}>{walletClient ? 'Sign in' : 'Connect a wallet first'}</Button>
        </Card>
      )}

      {state === 'ok' && data && (
        <div className="space-y-6">
          <Card padding={false}>
            <h2 className="border-b border-border px-4 py-2.5 text-xs font-semibold">Operations</h2>
            <dl className="grid grid-cols-1 divide-border sm:grid-cols-3 sm:divide-x">
              <Tile label="New orders" value={data.ops.tradingPaused ? 'Paused' : 'Open'} />
              <Tile label="Wallet setup and gasless funding" value={data.ops.walletSetupPaused ? 'Paused' : 'Open'} />
              <Tile label="Site notice" value={data.ops.notice ? 'Showing' : 'None'} sub={data.ops.notice ?? undefined} />
            </dl>
          </Card>

          <Card padding={false}>
            <h2 className="border-b border-border px-4 py-2.5 text-xs font-semibold">Polymarket Perps (all traders, from the public API)</h2>
            {data.markets ? (
              <dl className="grid grid-cols-2 divide-border sm:grid-cols-4 sm:divide-x">
                <Tile label="Markets" value={String(data.markets.count)} sub={data.markets.closeOnly ? `${data.markets.closeOnly} close-only` : undefined} />
                <Tile label="24h volume" value={fmtUsd(data.markets.volume24h)} />
                <Tile label="Open interest" value={fmtUsd(data.markets.openInterest)} />
              </dl>
            ) : <p className="px-4 py-4 text-sm text-text-muted">Polymarket&apos;s public API did not answer.</p>}
          </Card>

          <Card padding={false}>
            <h2 className="border-b border-border px-4 py-2.5 text-xs font-semibold">PerpsX users (Rewards and sync database)</h2>
            {data.db ? (
              <dl className="grid grid-cols-2 divide-border sm:grid-cols-5 sm:divide-x">
                <Tile label="Rewards members" value={data.db.rewardsAccounts.toLocaleString()} sub={`${data.db.newAccounts7d} new in 7 days`} />
                <Tile label="Active traders, 7d" value={data.db.activeTraders7d.toLocaleString()} sub="Who reported fills" />
                <Tile label="Reported volume, 7d" value={fmtUsd(data.db.reportedVolume7d)} sub="Self-reported, checked against trades" />
                <Tile label="Sync users" value={data.db.syncWallets.toLocaleString()} />
              </dl>
            ) : <p className="px-4 py-4 text-sm text-text-muted">No database configured, or it did not answer.</p>}
            <p className="border-t border-border px-4 py-2.5 text-[11px] text-text-dim">Exact PerpsX order volume comes from Polymarket&apos;s builder earnings once a builder fee is set; with a 0% fee there is no attribution.</p>
          </Card>

          <Card padding={false}>
            <h2 className="border-b border-border px-4 py-2.5 text-xs font-semibold">Configuration</h2>
            <ul className="divide-y divide-border">
              {data.config.map((c) => (
                <li key={c.key} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span>{c.label}</span>
                  <span className={clsx('flex items-center gap-1.5 text-xs', c.ok ? 'text-green' : 'text-amber-300')}>
                    {c.ok ? <Check aria-hidden="true" size={14} /> : <X aria-hidden="true" size={14} />}{c.ok ? 'Set' : 'Missing'}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <p className="text-[11px] text-text-dim">Signed in as {data.address} · {new Date(data.generatedAt).toLocaleTimeString()}</p>
        </div>
      )}
    </div>
  );
}
