'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { Card, Skeleton, Tabs } from '@/components/ui';
import { fmtUsd } from '@/lib/format-market';
import { Section, timeAgo } from './shared';

type Period = '24h' | '7d' | '30d' | 'all';
interface Data {
  available: boolean;
  receiptMetricsAvailable: boolean;
  receiptUnavailableReason: string | null;
  period: Period;
  generatedAt: string;
  coverage: 'attributed_receipts_only';
  metrics: { receipts: number; traders: number; notional: number; buyNotional: number; sellNotional: number; builderFeesByAsset: { asset: string; amount: number }[]; latestReceiptAt: string | null } | null;
  ingestion: { builderAddress: string | null; configured: boolean; wsConnected: boolean; lastWsMessageAt: string | null; lastRestSyncAt: string | null; lastDeepReconcileAt: string | null; asOfSequence: number | null; latestReceiptSequence: number | null; sequenceCaughtUp: boolean; latestReceiptAt: string | null; lastError: string | null };
  earningsSummary: null | { syncedAt: string | null; start: string | null; end: string | null; asOfSequence: number | null; traderCount: number; activeApprovalCount: number; reconciliation: { asset: string; receiptFills: number; summaryFills: number; receiptFees: number; summaryFees: number; difference: number }[] };
}

const number = (n: number) => n.toLocaleString();
const assetAmounts = (items: { asset: string; amount: number }[]) => items.length
  ? items.map((item) => `${item.amount.toLocaleString(undefined, { maximumFractionDigits: 8 })} ${item.asset}`).join(' · ')
  : '—';

export function BuilderAnalyticsPanel({ adminAddress }: { adminAddress: string }) {
  const [period, setPeriod] = useState<Period>('7d');
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['admin', adminAddress, 'builder-analytics', period],
    queryFn: async () => {
      const response = await fetch(`/api/admin/builder-analytics?period=${period}`, { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) throw new Error('Builder analytics unavailable');
      return await response.json() as Data;
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  if (error && !data) return <Card><p className="text-sm text-text-muted">Could not load builder receipt analytics. <button className="underline" onClick={() => void refetch()}>Retry</button></p></Card>;
  if (data && !data.available) return <Card><p className="text-sm text-text-muted">Builder receipt analytics need the database.</p></Card>;

  const m = data?.receiptMetricsAvailable ? data.metrics : null;
  const i = data?.ingestion;
  const freshness = i?.lastRestSyncAt ? `${timeAgo(i.lastRestSyncAt)} · REST backfill` : 'No successful REST sync yet';
  const tiles = [
    { label: 'Attributed notional', value: m ? fmtUsd(m.notional) : '—', hint: 'Sum of receipt notionals' },
    { label: 'Fill receipts', value: m ? number(m.receipts) : '—', hint: 'Deduplicated by earning ID' },
    { label: 'Attributed traders', value: m ? number(m.traders) : '—', hint: 'Distinct privacy-preserving IDs' },
    { label: 'Builder fees (receipts)', value: m ? assetAmounts(m.builderFeesByAsset) : '—', hint: 'Grouped by fee asset' },
    { label: 'Buy-side notional', value: m ? fmtUsd(m.buyNotional) : '—', hint: 'Attributed receipt side' },
    { label: 'Sell-side notional', value: m ? fmtUsd(m.sellNotional) : '—', hint: 'Attributed receipt side' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs size="sm" label="Attribution period" tabs={[{ id: '24h', label: '24 hours' }, { id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }, { id: 'all', label: 'All time' }]} active={period} onChange={(id) => setPeriod(id as Period)} />
        <span className="flex items-center gap-2 text-[11px] text-text-dim">
          <span><RefreshCw aria-hidden="true" size={11} className={clsx('mr-1 inline', isFetching && 'animate-spin')} />{freshness} · {isFetching ? 'updating' : 'auto refresh 30 s'}</span>
          <button type="button" onClick={() => void refetch()} className="underline underline-offset-2 hover:text-white" aria-label="Refresh builder analytics">Refresh</button>
        </span>
      </div>

      <Section title="Polymarket Perps builder receipts">
        {!data?.receiptMetricsAvailable && <p role="status" className="border-b border-amber-300/20 bg-amber-300/[0.04] px-4 py-3 text-xs text-amber-200">{data?.receiptUnavailableReason ?? 'Receipt totals are unavailable until attribution and the receipt collector are confirmed active.'} PerpsX fees remain at zero; this panel will show attributed receipts only after a supported attribution path is confirmed and active.</p>}
        {!m && !data ? <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div> : m ? (
          <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-6 [&>div]:border-b [&>div]:border-border lg:[&>div:nth-child(n+7)]:border-b-0">
            {tiles.map((tile) => <div key={tile.label} className="min-w-0 px-4 py-3.5"><dt className="truncate text-xs text-text-muted">{tile.label}</dt><dd className="mt-1 truncate font-data text-lg font-semibold tabular-nums">{tile.value}</dd><dd className="truncate text-[11px] text-text-dim">{tile.hint}</dd></div>)}
          </dl>
        ) : <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-6 [&>div]:border-b [&>div]:border-border">
          {['Attributed notional', 'Fill receipts', 'Attributed traders', 'Builder fees', 'Buy-side notional', 'Sell-side notional'].map((label) => <div key={label} className="min-w-0 px-4 py-3.5"><dt className="truncate text-xs text-text-muted">{label}</dt><dd className="mt-1 font-data text-lg font-semibold tabular-nums">—</dd><dd className="text-[11px] text-text-dim">Unavailable until attribution is confirmed active</dd></div>)}
        </dl>}
        {error && data && <p role="status" className="border-t border-amber-300/20 px-4 py-2 text-[11px] text-amber-200">Refresh failed. Showing the last successful update.</p>}
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">These are Polymarket receipts for orders attributed to the PerpsX builder. They do not represent all PerpsX orders or total venue volume. Buy and sell totals describe receipt sides and should not be added together as unique matched-market volume.</p>
      </Section>

      <Section title="Collector health">
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div><p className="text-xs text-text-muted">Live receipt stream</p><p className="mt-1 flex items-center gap-1.5 text-sm">{i?.wsConnected ? <CheckCircle2 size={14} className="text-green" /> : <AlertTriangle size={14} className="text-amber-300" />}{i?.wsConnected ? 'Connected' : 'Not connected'}</p></div>
          <div><p className="text-xs text-text-muted">Last REST reconciliation</p><p className="mt-1 text-sm tabular-nums">{i?.lastRestSyncAt ? timeAgo(i.lastRestSyncAt) : 'Not yet synced'}</p></div>
          <div><p className="text-xs text-text-muted">Last stream receipt</p><p className="mt-1 text-sm tabular-nums">{i?.lastWsMessageAt ? timeAgo(i.lastWsMessageAt) : 'No stream receipt yet'}</p></div>
          <div><p className="text-xs text-text-muted">Last deep backfill</p><p className="mt-1 text-sm tabular-nums">{i?.lastDeepReconcileAt ? timeAgo(i.lastDeepReconcileAt) : 'Not yet completed'}</p></div>
          <div><p className="text-xs text-text-muted">Indexed sequence</p><p className="mt-1 font-data text-sm tabular-nums">{i?.asOfSequence == null ? '—' : number(i.asOfSequence)}</p></div>
          <div><p className="text-xs text-text-muted">REST index coverage</p><p className={clsx('mt-1 text-sm', i?.sequenceCaughtUp ? 'text-green' : 'text-amber-200')}>{i?.sequenceCaughtUp ? 'Caught up' : `Behind latest receipt${i?.latestReceiptSequence == null ? '' : ` · ${number(i.latestReceiptSequence)}`}`}</p></div>
        </div>
        {!i?.configured && <p className="border-t border-border px-4 py-3 text-xs text-amber-200">The collector has not authenticated. Configure its worker-only Perps credentials and confirm they belong to the registered builder account.</p>}
        {i?.lastError && <p className="border-t border-border px-4 py-3 text-xs text-red">Latest collector error: {i.lastError}</p>}
      </Section>

      <Section title="Polymarket earnings-summary reconciliation">
        {!data?.earningsSummary ? <p className="px-4 py-4 text-sm text-text-muted">No settled earnings summary has been synced yet. The collector stores a 90-day summary during its daily backfill and reconnect recovery.</p> : (
          <>
            <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-border px-4 py-2 text-[11px] text-text-dim">
              <span>Summary synced {data.earningsSummary.syncedAt ? timeAgo(data.earningsSummary.syncedAt) : '—'}</span>
              <span>Indexed sequence {data.earningsSummary.asOfSequence == null ? '—' : number(data.earningsSummary.asOfSequence)}</span>
              <span>{number(data.earningsSummary.traderCount)} traders</span>
              <span>{number(data.earningsSummary.activeApprovalCount)} active approvals</span>
            </div>
            {data.earningsSummary.reconciliation.length === 0 ? <p className="px-4 py-4 text-sm text-text-muted">No attributed receipts in this summary window.</p> : (
              <div className="data-table-scroll">
                <table className="data-table w-full min-w-[560px] text-xs">
                  <thead className="text-text-muted"><tr className="border-b border-border"><th scope="col" className="px-4 py-2 text-left font-medium">Fee asset</th><th scope="col" className="px-4 py-2 text-right font-medium">Receipt fills</th><th scope="col" className="px-4 py-2 text-right font-medium">Summary fills</th><th scope="col" className="px-4 py-2 text-right font-medium">Receipt fees</th><th scope="col" className="px-4 py-2 text-right font-medium">Summary fees</th><th scope="col" className="px-4 py-2 text-right font-medium">Check</th></tr></thead>
                  <tbody className="font-data tabular-nums">
                    {data.earningsSummary.reconciliation.map((row) => {
                      const matched = row.receiptFills === row.summaryFills && Math.abs(row.difference) < 1e-8;
                      const amount = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 8 })} ${row.asset}`;
                      return <tr key={row.asset} className="border-b border-border/60 last:border-0"><th scope="row" className="px-4 py-2 text-left font-medium">{row.asset}</th><td className="px-4 py-2 text-right">{number(row.receiptFills)}</td><td className="px-4 py-2 text-right">{number(row.summaryFills)}</td><td className="px-4 py-2 text-right">{amount(row.receiptFees)}</td><td className="px-4 py-2 text-right">{amount(row.summaryFees)}</td><td className={clsx('px-4 py-2 text-right', matched ? 'text-green' : 'text-amber-300')}>{matched ? 'Matched' : `Δ ${amount(row.difference)}`}</td></tr>;
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Section>

      <Card className="space-y-1 text-xs text-text-dim">
        <p>Fees shown here are the sum of receipt-level builder fees. Reconcile against Polymarket’s settled earnings summary before reporting realized revenue.</p>
        <p>Trader identifiers are HMAC fingerprints; this panel does not expose trader wallet addresses. Last panel refresh: {data?.generatedAt ? timeAgo(data.generatedAt) : '—'}.</p>
      </Card>
    </div>
  );
}
