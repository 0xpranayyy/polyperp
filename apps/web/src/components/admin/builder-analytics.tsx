'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { Card, Skeleton, Tabs } from '@/components/ui';
import { Section, timeAgo } from './shared';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { createBuilderAnalyticsCredentials } from '@/lib/polymarket/session';

type Period = '24h' | '7d' | '30d' | '90d' | '365d' | 'all';
import type { Coverage } from '@/lib/server/fill-coverage';
interface Data {
  fillCoverage?: Coverage | null;
  available: boolean;
  expectedBuilderAddress?: string | null;
  receiptMetricsAvailable: boolean;
  receiptUnavailableReason: string | null;
  period: Period;
  range: { start: string | null; end: string };
  generatedAt: string;
  coverage: 'attributed_receipts_only';
  retention: { oldestReceiptAt: string | null; newestReceiptAt: string | null; futureDatedReceiptsExcluded: number; sourceLookbackDays: number };
  earningsSummaryInvalid: boolean;
  metrics: { receipts: number; traders: number; notional: string; buyNotional: string; sellNotional: string; builderFeesByAsset: { asset: string; amount: string }[]; firstReceiptAt: string | null; latestReceiptAt: string | null };
  ingestion: { builderAddress: string | null; configured: boolean; wsConnected: boolean; lastWsMessageAt: string | null; lastRestSyncAt: string | null; lastDeepReconcileAt: string | null; asOfSequence: number | null; latestReceiptSequence: number | null; sequenceCaughtUp: boolean; latestReceiptAt: string | null; lastError: string | null };
  earningsSummary: null | { syncedAt: string | null; start: string | null; end: string | null; asOfSequence: number | null; traderCount: number; activeApprovalCount: number; reconciliationStatus: 'unavailable' | 'invalid_window' | 'matched' | 'mismatch'; reconciliation: { asset: string; receiptFills: number; summaryFills: number; receiptFees: string; summaryFees: string; difference: string }[] };
}

const number = (n: number) => n.toLocaleString();
function decimalParts(value: string) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return null;
  return { negative: match[1] === '-', whole: match[2], fraction: match[3] ?? '' };
}

function exactUsd(value: string) {
  const parts = decimalParts(value);
  if (!parts) return '—';
  const centsText = parts.fraction.padEnd(2, '0').slice(0, 2);
  let cents = BigInt(parts.whole) * BigInt(100) + BigInt(centsText || '0');
  if ((parts.fraction[2] ?? '0') >= '5') cents += BigInt(1);
  const dollars = cents / BigInt(100);
  const remainder = String(cents % BigInt(100)).padStart(2, '0');
  const sign = parts.negative && cents > BigInt(0) ? '−' : '';
  return `${sign}$${dollars.toLocaleString()}.${remainder}`;
}

function exactDecimal(value: string) {
  const parts = decimalParts(value);
  if (!parts) return '—';
  const whole = BigInt(parts.whole).toLocaleString();
  const fraction = parts.fraction.replace(/0+$/, '');
  const sign = parts.negative && (BigInt(parts.whole) > BigInt(0) || /[1-9]/.test(fraction)) ? '−' : '';
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

const assetAmounts = (items: { asset: string; amount: string }[]) => items.length
  ? items.map((item) => `${exactDecimal(item.amount)} ${item.asset}`).join(' · ')
  : '—';

function utcTimestamp(value: string | null) {
  return value ? `${value.slice(0, 16).replace('T', ' ')} UTC` : '—';
}

export function BuilderAnalyticsPanel({ adminAddress, isOperator = false }: { adminAddress: string; isOperator?: boolean }) {
  const [period, setPeriod] = useState<Period>('7d');
  const [workerCredentials, setWorkerCredentials] = useState<{ proxy: string; secret: string; expiresAt: number; account: string } | null>(null);
  const [credentialsVisible, setCredentialsVisible] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [replaceAcknowledged, setReplaceAcknowledged] = useState(false);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const { walletClient, address } = usePolymarketWalletClient();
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

  const c = data?.fillCoverage;
  const m = data?.metrics;
  const i = data?.ingestion;
  const freshness = i?.lastRestSyncAt ? `${timeAgo(i.lastRestSyncAt)} · REST backfill` : 'No successful REST sync yet';
  const tiles = [
    { label: 'Recorded receipt notional', value: m ? exactUsd(m.notional) : '—', hint: 'Polymarket attributed receipts' },
    { label: 'Fill receipts', value: m ? number(m.receipts) : '—', hint: 'Deduplicated by earning ID' },
    { label: 'Attributed traders', value: m ? number(m.traders) : '—', hint: 'Distinct privacy-preserving IDs' },
    { label: 'Builder fees (receipts)', value: m ? assetAmounts(m.builderFeesByAsset) : '—', hint: 'Grouped by fee asset' },
    { label: 'Buy-side notional', value: m ? exactUsd(m.buyNotional) : '—', hint: 'Recorded receipt side' },
    { label: 'Sell-side notional', value: m ? exactUsd(m.sellNotional) : '—', hint: 'Recorded receipt side' },
  ];

  const periodLabel = period === 'all' ? 'all retained history' : period === '365d' ? 'the last year' : `the last ${period}`;

  const provisionWorker = async () => {
    if (!walletClient || !data?.expectedBuilderAddress) return;
    setProvisioning(true);
    setProvisionError(null);
    setWorkerCredentials(null);
    setCredentialsVisible(false);
    try {
      const credentials = await createBuilderAnalyticsCredentials(walletClient, data.expectedBuilderAddress);
      setWorkerCredentials(credentials);
    } catch (cause) {
      setProvisionError(cause instanceof Error ? cause.message : 'Could not create and verify builder worker credentials.');
    } finally {
      setProvisioning(false);
    }
  };

  const copyCredential = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      setProvisionError(`Clipboard access failed for ${label}. Reveal it and copy manually.`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs size="sm" label="Attribution period" tabs={[{ id: '24h', label: '24 hours' }, { id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }, { id: '90d', label: '90 days' }, { id: '365d', label: '1 year' }, { id: 'all', label: 'All retained' }]} active={period} onChange={(id) => setPeriod(id as Period)} />
        <span className="flex items-center gap-2 text-[11px] text-text-dim">
          <span><RefreshCw aria-hidden="true" size={11} className={clsx('mr-1 inline', isFetching && 'animate-spin')} />{freshness} · {isFetching ? 'updating' : 'auto refresh 30 s'}</span>
          <button type="button" onClick={() => void refetch()} className="underline underline-offset-2 hover:text-white" aria-label="Refresh builder analytics">Refresh</button>
        </span>
      </div>

      <Section title="Fill and fee reconciliation">
        <div className="space-y-2 p-4 text-xs text-text-muted">
          {!c ? <p>{data ? 'Independent fill check unavailable' : 'Checking fills…'}</p> : <>
            <p className="text-sm text-white">{c.matched} matched · {c.pending} pending · <span className={c.review ? 'text-amber-400' : ''}>{c.review} need review</span> · {c.unlinked} unlinked</p>
            <p>Venue fills (30-day cache) · {c.venue} in range · {c.scan.accounts} accounts tracked · {c.scan.delayed} delayed · {c.scan.errors} failed</p>
            <p>Browser reports supplement venue data. Unlinked fills may come from other platforms and cannot confirm PerpsX attribution. Missing receipts are flagged after a healthy sync at least 15 minutes after the fill. Zero fees can reflect rounding.</p>
            {c.evidence && <p>Recovered links · {c.evidence.recovered} via client order ID or reported builder tag</p>}
            {!!c.unresolved?.length && <details>
              <summary className="cursor-pointer text-amber-400">Investigate unlinked fills · {c.evidence.noFee} zero fee · {c.evidence.charged} charged · {c.evidence.unknown} unknown</summary>
              <p>Session timing and fee amounts alone cannot identify an order’s origin. Showing up to 20 recent fills.</p>
              {c.unresolved.map((item,index) => <p key={index} className="break-all py-1">{item.reason} · {item.market} · {timeAgo(item.at)} · Trade {item.trade} · Order {item.order}</p>)}
            </details>}
            {c.truncated && <p>Showing the latest 5,000 observations.</p>}
            {c.issues.map((issue,index) => <p key={index} className="break-all text-amber-400">{issue.reason} · {issue.market} · {timeAgo(issue.at)} · Trade {issue.trade} · Order {issue.order}</p>)}
            {c.review > 20 && <p>Showing the latest 20 exceptions. Select a shorter period to narrow results.</p>}
          </>}
        </div>
      </Section>

      {isOperator && (
        <Section title="Provision the PerpsX receipt collector">
          <div className="space-y-3 p-4">
            <p className="text-xs leading-relaxed text-text-muted">
              This is an operator setup for the dedicated builder Perps account, not a trader action. Connect the account owner’s wallet, then authorize a read-only session for <span className="font-data">{data?.expectedBuilderAddress ?? 'the configured builder account'}</span>. It does not place an order, move funds, change builder fees, or replace your active trading session.
            </p>
            {!workerCredentials ? (
              <div className="space-y-3">
                <label className="flex max-w-3xl items-start gap-2 text-xs text-amber-200">
                  <input type="checkbox" checked={replaceAcknowledged} onChange={(event) => setReplaceAcknowledged(event.target.checked)} className="mt-0.5 accent-lime-400" />
                  Creating this unlabelled proxy may replace the account’s existing unlabelled proxy and invalidate credentials using it. I have checked that this will not disrupt another worker.
                </label>
                <button type="button" disabled={!walletClient || !data?.expectedBuilderAddress || !replaceAcknowledged || provisioning} onClick={() => void provisionWorker()} className="inline-flex min-h-9 items-center rounded-md border border-border px-3 text-xs font-medium text-white hover:bg-white/[0.05] disabled:cursor-not-allowed disabled:opacity-50">
                  {provisioning ? 'Authorizing and verifying…' : walletClient ? 'Create worker credentials' : 'Connect the builder owner wallet'}
                </button>
              </div>
            ) : (
              <div className="space-y-3 rounded-md border border-amber-300/30 bg-amber-300/[0.04] p-3">
                <p className="text-xs text-amber-200">Credentials are shown only in this page’s memory. Copy them directly into the Fly app’s secret manager, then clear this panel. Never put them in Vercel, source control, chat, or logs.</p>
                <CredentialRow label="PERPS_BUILDER_PROXY" value={workerCredentials.proxy} visible={credentialsVisible} onCopy={() => void copyCredential(workerCredentials.proxy, 'proxy')} />
                <CredentialRow label="PERPS_BUILDER_SECRET" value={workerCredentials.secret} visible={credentialsVisible} onCopy={() => void copyCredential(workerCredentials.secret, 'secret')} />
                <p className="text-[11px] text-text-dim">Verified account {workerCredentials.account} · expires {new Date(workerCredentials.expiresAt).toLocaleString()} · refresh before expiry.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setCredentialsVisible((value) => !value)} className="rounded-md border border-border px-3 py-1.5 text-xs">{credentialsVisible ? 'Hide values' : 'Reveal values'}</button>
                  <button type="button" onClick={() => { setWorkerCredentials(null); setCredentialsVisible(false); setProvisionError(null); setReplaceAcknowledged(false); }} className="rounded-md border border-border px-3 py-1.5 text-xs">Clear from screen</button>
                </div>
              </div>
            )}
            {address && data?.expectedBuilderAddress && address.toLowerCase() !== data.expectedBuilderAddress.toLowerCase() && <p className="text-xs text-amber-200">Connected signer: {address}. The Perps account will be explicitly selected and verified before credentials are shown.</p>}
            {provisionError && <p role="alert" className="text-xs text-red">{provisionError}</p>}
            <p className="text-[11px] text-text-dim">Polymarket sessions default to a one-week expiry. This tool never persists the proxy secret or private key to browser storage. The worker itself still verifies that the credentials resolve to the configured builder account before ingesting data.</p>
          </div>
        </Section>
      )}

      <Section title="Polymarket Perps builder receipts">
        {!data?.receiptMetricsAvailable && <p role="status" className="border-b border-amber-300/30 bg-amber-300/[0.07] px-4 py-3 text-xs leading-relaxed text-amber-200">{data?.receiptUnavailableReason ?? 'The receipt collector has not confirmed current coverage.'} The numbers below are saved receipt rows for {periodLabel}; an ingestion gap means they may be incomplete. A zero here is not proof of zero trading.</p>}
        {data?.receiptMetricsAvailable && <p role="status" className="border-b border-green/20 bg-green/[0.04] px-4 py-2 text-xs leading-relaxed text-green">The collector reports a fresh REST sync and a caught-up sequence as of {utcTimestamp(data.generatedAt)}. These figures still cover only builder-attributed receipts; the official summary check below has its own timestamp.</p>}
        {data && (period === '365d' || period === 'all') && <p role="status" className="border-b border-amber-300/30 bg-amber-300/[0.07] px-4 py-3 text-xs leading-relaxed text-amber-200">This view is longer than Polymarket’s {data.retention.sourceLookbackDays}-day receipt backfill. Older saved rows are shown, but their coverage cannot be certified as complete; “All retained” is not a lifetime total.</p>}
        {data && <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-border px-4 py-2 text-[11px] text-text-dim">
          <span>{data.range.start ? `Window: ${utcTimestamp(data.range.start)} → ${utcTimestamp(data.range.end)}` : `All retained since ${utcTimestamp(data.retention.oldestReceiptAt)} → ${utcTimestamp(data.range.end)}`}</span>
          {data.range.start && <span>Oldest saved receipt: {utcTimestamp(data.retention.oldestReceiptAt)}</span>}
          <span>First receipt in window: {utcTimestamp(m?.firstReceiptAt ?? null)}</span>
          <span>Latest receipt in window: {utcTimestamp(m?.latestReceiptAt ?? null)}</span>
          <span>{number(data.retention.futureDatedReceiptsExcluded)} future-dated receipt(s) excluded</span>
        </div>}
        {!data ? <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div> : (
          <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-6 [&>div]:border-b [&>div]:border-border lg:[&>div:nth-child(n+7)]:border-b-0">
            {tiles.map((tile) => <div key={tile.label} className="min-w-0 px-4 py-3.5"><dt className="truncate text-xs text-text-muted">{tile.label}</dt><dd className="mt-1 truncate font-data text-lg font-semibold tabular-nums">{tile.value}</dd><dd className="truncate text-[11px] text-text-dim">{tile.hint}</dd></div>)}
          </dl>
        )}
        {error && data && <p role="status" className="border-t border-amber-300/20 px-4 py-2 text-[11px] text-amber-200">Refresh failed. Showing the last successful update.</p>}
        <p className="border-t border-border px-4 py-2 text-[11px] leading-relaxed text-text-dim">These are stored Polymarket receipts for orders attributed to the PerpsX builder. They are not all PerpsX trades or total venue volume. The collector backfills at most {data?.retention.sourceLookbackDays ?? 90} days from Polymarket; “All retained” means rows still present in this database and does not establish lifetime coverage. Buy and sell receipt-side notional must not be added as unique matched-market volume.</p>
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
        {!i?.configured && !i?.lastError && <p className="border-t border-border px-4 py-3 text-xs text-amber-200">The collector is not authenticated. Renew credentials only through the approved worker secret manager, verify they belong to the registered builder account, then restart the collector.</p>}
        {i?.lastError && <p className="border-t border-border px-4 py-3 text-xs text-red">Latest collector error: {i.lastError}</p>}
      </Section>

      <Section title="Polymarket earnings-summary reconciliation">
        {!data?.earningsSummary ? <p className="px-4 py-4 text-sm text-text-muted">{data?.earningsSummaryInvalid ? 'The stored settled earnings summary failed validation and was not reconciled. Check restricted collector logs and sync a fresh summary.' : 'No settled earnings summary has been synced yet. The collector stores a 90-day summary during its daily backfill and reconnect recovery.'}</p> : (
          <>
            <p role="status" className={clsx('border-b px-4 py-2 text-xs', data.earningsSummary.reconciliationStatus === 'matched' ? 'border-green/20 text-green' : 'border-amber-300/20 text-amber-200')}>
              {data.earningsSummary.reconciliationStatus === 'matched' ? 'Stored receipts match the stored Polymarket summary for the summary window below.' : data.earningsSummary.reconciliationStatus === 'mismatch' ? 'Stored receipts do not match the stored Polymarket summary. Do not use these values as reconciled earnings.' : 'The stored summary window is invalid or extends into the future; it was not reconciled.'}
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-border px-4 py-2 text-[11px] text-text-dim">
              <span>Summary window: {utcTimestamp(data.earningsSummary.start)} → {utcTimestamp(data.earningsSummary.end)}</span>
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
                      const matched = row.receiptFills === row.summaryFills && row.difference === '0';
                      const amount = (n: string) => `${exactDecimal(n)} ${row.asset}`;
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

function CredentialRow({ label, value, visible, onCopy }: { label: string; value: string; visible: boolean; onCopy: () => void }) {
  return <div className="grid gap-2 sm:grid-cols-[210px_minmax(0,1fr)_auto] sm:items-center">
    <span className="font-data text-xs">{label}</span>
    <input aria-label={label} readOnly type={visible ? 'text' : 'password'} value={value} autoComplete="off" spellCheck={false} className="min-w-0 rounded border border-border bg-black px-2 py-1.5 font-data text-xs" />
    <button type="button" onClick={onCopy} className="rounded-md border border-border px-3 py-1.5 text-xs">Copy</button>
  </div>;
}
