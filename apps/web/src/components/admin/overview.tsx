'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import clsx from 'clsx';
import { CheckCircle2 } from 'lucide-react';
import { fmtUsd } from '@/lib/format-market';
import { Card, Skeleton, Tabs } from '@/components/ui';
import { AreaChart, Funnel, Kpi, RankBars, RetentionGrid } from './charts';
import { Section, shortAddr, timeAgo } from './shared';

type Period = '24h' | '7d' | '30d';
interface Kpis { pageViews: number; walletsConnected: number; activeTraders: number; firstObservedTraders: number; ordersPlaced: number; ordersFailed: number; fills: number; volume: number; deposits: number; depositUsd: number; withdrawals: number; withdrawalUsd: number }
interface Overview {
  available: boolean; period: Period; generatedAt: string; windowEnd: string;
  freshness: { latestActivityAt: string | null; latestPageViewHour: string | null; reportedEvents: number; browserReportedEvents: number; serverRecordedEvents: number; walletEvents: number; unverifiedWalletEvents: number };
  sessionHealth: { opened: number; renewed: number; failed: number; browserReported: number; serverRecorded: number; latestFailureAt: string | null; failureReasons: { reason: string; count: number }[] };
  current: Kpis; previous: Kpis;
  series: { t: string; pageViews: number; activeWallets: number; volume: number; orders: number }[];
  funnel: { step: string; value: number }[];
  failures: { reason: string; count: number }[];
  markets: { market: string; volume: number; fills: number; traders: number }[];
  recent: { at: string; type: string; source: 'browser_reported' | 'app_server'; identityKind: string; address: string | null; verified: boolean; market: string | null; side: string | null; notionalUsd: number | null; reason: string | null }[];
  retention: { week: string; size: number; weeks: (number | null)[] }[];
  verifiedShare: number | null;
}
interface BuilderReceipts {
  available: boolean;
  receiptMetricsAvailable: boolean;
  receiptUnavailableReason: string | null;
  period: Period;
  generatedAt: string;
  coverage: 'attributed_receipts_only';
  metrics: null | {
    receipts: number;
    traders: number;
    notional: number;
    buyNotional: number;
    sellNotional: number;
    builderFeesByAsset: { asset: string; amount: number }[];
    latestReceiptAt: string | null;
  };
  ingestion: { lastRestSyncAt: string | null; sequenceCaughtUp: boolean; latestReceiptSequence: number | null; asOfSequence: number | null };
}

const EVENT_TEXT: Record<string, string> = {
  wallet_connected: 'Connected a wallet', session_opened: 'Trading session opened or resumed', session_renewed: 'Trading session renewed', session_failed: 'Trading session failed',
  invite_created: 'Created invite codes', invite_redeemed: 'Redeemed an invite', access_granted: 'Beta access granted', access_revoked: 'Beta access revoked', rewards_joined: 'Joined Rewards',
  order_placed: 'Order submitted', order_failed: 'Order failed', order_filled: 'Fill observed', order_cancelled: 'Cancelled an order',
  position_opened: 'Position appeared in snapshot', position_updated: 'Position snapshot changed', position_closed: 'Position absent from snapshot',
  deposit_started: 'Deposit started', deposit: 'Deposit reported complete', deposit_failed: 'Deposit failed',
  withdrawal_started: 'Withdrawal started', withdrawal: 'Withdrawal reported complete', withdrawal_failed: 'Withdrawal failed',
  reward_earned: 'Rewards event reported', referral_joined: 'Referral joined', integration_health: 'Integration status reported',
};
const num = (v: number) => v.toLocaleString();
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
const PAGE_VIEW_TIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  dateStyle: 'medium',
  timeStyle: 'short',
});
function formatPageViewHour(value: string | null | undefined): string {
  if (!value) return 'No page loads yet';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return `${PAGE_VIEW_TIME_FORMAT.format(date)} UTC`;
}

export function ActivityOverview({ adminAddress, isOperator, onOpenUser }: { adminAddress: string; isOperator: boolean; onOpenUser: (address: string) => void }) {
  const [period, setPeriod] = useState<Period>('7d');
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['admin', adminAddress, 'activity', period],
    queryFn: async () => {
      const res = await fetch(`/api/admin/activity?period=${period}`, { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) throw new Error('Activity unavailable');
      return await res.json() as Overview;
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const { data: receipts, error: receiptsError, isFetching: receiptsFetching, refetch: refetchReceipts } = useQuery({
    queryKey: ['admin', adminAddress, 'activity-builder-receipts', period],
    queryFn: async () => {
      const res = await fetch(`/api/admin/builder-analytics?period=${period}`, { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) throw new Error('Builder receipts unavailable');
      return await res.json() as BuilderReceipts;
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  if (error && !data) return <Card><p className="text-sm text-text-muted">Could not load activity. <button className="underline" onClick={() => void refetch()}>Retry</button></p></Card>;
  if (data && !data.available) return <Card><p className="text-sm text-text-muted">Activity needs the database (DATABASE_URL).</p></Card>;

  const c = data?.current;
  const p = data?.previous;
  const bucket = period === '24h' ? 'hour' : 'day';
  const placedTotal = (k?: Kpis) => (k ? k.ordersPlaced + k.ordersFailed : 0);
  const periodLabel = period === '24h' ? '24 complete UTC hours' : period === '7d' ? '7 complete UTC days' : '30 complete UTC days';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs size="sm" label="Period" tabs={[{ id: '24h', label: '24h' }, { id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }]} active={period} onChange={(id) => setPeriod(id as Period)} />
        <span className="text-[11px] text-text-dim">{periodLabel}, compared with the preceding window · refreshed {data?.generatedAt ? timeAgo(data.generatedAt) : '—'} · {isFetching ? 'updating' : 'auto refresh 30 s'}</span>
      </div>

      <Section title="PerpsX activity">
        {!c || !p ? <div className="p-4"><Skeleton className="h-36 w-full" /></div> : (
          <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-6 [&>div]:border-b [&>div]:border-border lg:[&>div:nth-child(n+7)]:border-b-0">
            <Kpi label="Page views" value={num(c.pageViews)} current={c.pageViews} previous={p.pageViews} hint="Anonymous page loads; no cookies" />
            <Kpi label="Wallets connected" value={num(c.walletsConnected)} current={c.walletsConnected} previous={p.walletsConnected} />
            <Kpi label="Reported active traders" value={num(c.activeTraders)} current={c.activeTraders} previous={p.activeTraders} hint="Wallets with a browser-reported order or fill" />
            <Kpi label="First observed traders" value={num(c.firstObservedTraders)} current={c.firstObservedTraders} previous={p.firstObservedTraders} hint="First order in retained event history; not a lifetime count" />
            <Kpi label="Reported fill volume" value={fmtUsd(c.volume)} current={c.volume} previous={p.volume} hint="Browser-reported notional; not verified against Polymarket" />
            <Kpi label="Reported fills" value={num(c.fills)} current={c.fills} previous={p.fills} />
            <Kpi label="Reported orders" value={num(c.ordersPlaced)} current={c.ordersPlaced} previous={p.ordersPlaced} />
            <Kpi label="Reported order failures" value={num(c.ordersFailed)} current={c.ordersFailed} previous={p.ordersFailed} goodWhen="down" />
            <Kpi label="Reported failure rate" value={pct(c.ordersFailed, placedTotal(c))} current={placedTotal(c) ? c.ordersFailed / placedTotal(c) : 0} previous={placedTotal(p) ? p.ordersFailed / placedTotal(p) : 0} goodWhen="down" />
            <Kpi label="Reported deposits" value={fmtUsd(c.depositUsd)} current={c.depositUsd} previous={p.depositUsd} hint={`${c.deposits} browser reports; not ledger-confirmed`} />
            <Kpi label="Reported withdrawals" value={fmtUsd(c.withdrawalUsd)} current={c.withdrawalUsd} previous={p.withdrawalUsd} goodWhen="down" hint={`${c.withdrawals} browser reports; not ledger-confirmed`} />
          </dl>
        )}
        {error && data && <p role="status" className="border-t border-amber-300/20 px-4 py-2 text-[11px] text-amber-200">Refresh failed. Showing the last successful update.</p>}
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">
          Orders, fills, volume, deposits and withdrawals here are PerpsX browser reports, not venue or ledger confirmations. A wallet match confirms which signed-in account sent a report; it does not verify execution or settlement. Only Polymarket builder receipts in Attribution confirm attributed fills. Venue-wide open positions and position value remain unavailable. Page loads are anonymous counts, not unique visitors.
          {data?.verifiedShare != null && <> {Math.round(data.verifiedShare * 100)}% of address-linked browser reports came from a session signed in as that wallet; this is identity matching, not venue verification.</>}
        </p>
      </Section>

      <Section title="Trading session reliability">
        <dl className="grid grid-cols-2 divide-border sm:grid-cols-4 [&>div]:border-b [&>div]:border-border">
          <ReceiptKpi label="Session opens / resumes" value={num(data?.sessionHealth.opened ?? 0)} />
          <ReceiptKpi label="Session renewals" value={num(data?.sessionHealth.renewed ?? 0)} />
          <ReceiptKpi label="Reported session failures" value={num(data?.sessionHealth.failed ?? 0)} />
          <ReceiptKpi label="Latest reported failure" value={data?.sessionHealth.latestFailureAt ? timeAgo(data.sessionHealth.latestFailureAt) : 'None'} />
        </dl>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-[11px] text-text-dim">
          <span>{num(data?.sessionHealth.browserReported ?? 0)} browser reports</span>
          <span>{num(data?.sessionHealth.serverRecorded ?? 0)} server events</span>
          {(data?.sessionHealth.failureReasons ?? []).map((row) => <span key={row.reason}>{row.reason.replace(/_/g, ' ')}: {num(row.count)}</span>)}
        </div>
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">These are app telemetry events, not a live Polymarket credential check. Browser reports can be missed or altered; use the account’s Polymarket session list to confirm current credentials.</p>
      </Section>

      <Section title="Verified Polymarket builder receipts">
        {receiptsFetching && !receipts ? <div className="p-4"><Skeleton className="h-24 w-full" /></div> : receiptsError && !receipts ? (
          <p className="px-4 py-4 text-sm text-text-muted">Receipt data unavailable. <button className="underline" onClick={() => void refetchReceipts()}>Retry</button></p>
        ) : !receipts?.available || !receipts?.receiptMetricsAvailable || !receipts.metrics ? (
          <div className="space-y-2 px-4 py-4">
            <p className="text-sm text-amber-200">Receipt totals unavailable{receipts?.receiptUnavailableReason ? `: ${receipts.receiptUnavailableReason}` : '. Check worker and database configuration.'}</p>
            {receipts?.ingestion.lastRestSyncAt && <p className="text-xs text-text-dim">Last REST reconciliation {timeAgo(receipts.ingestion.lastRestSyncAt)} · {receipts.ingestion.sequenceCaughtUp ? 'sequence caught up' : 'sequence behind latest receipt'}</p>}
          </div>
        ) : (
          <>
            <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-6 [&>div]:border-b [&>div]:border-border lg:[&>div:nth-child(n+4)]:border-b-0">
              <ReceiptKpi label="Attributed fill receipts" value={num(receipts.metrics.receipts)} />
              <ReceiptKpi label="Attributed traders" value={num(receipts.metrics.traders)} />
              <ReceiptKpi label="Attributed notional" value={fmtUsd(receipts.metrics.notional)} />
              <ReceiptKpi label="Buy-side notional" value={fmtUsd(receipts.metrics.buyNotional)} />
              <ReceiptKpi label="Sell-side notional" value={fmtUsd(receipts.metrics.sellNotional)} />
              <ReceiptKpi label="Builder fees by asset" value={receipts.metrics.builderFeesByAsset.length ? receipts.metrics.builderFeesByAsset.map((fee) => `${fee.amount.toLocaleString(undefined, { maximumFractionDigits: 8 })} ${fee.asset}`).join(' · ') : '—'} />
            </dl>
            <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">
              Polymarket builder receipts only; this is the rolling {period === '24h' ? '24 hours' : period === '7d' ? '7 days' : '30 days'} window, not the complete UTC-day window above and not all PerpsX trades. Last REST reconciliation {receipts.ingestion.lastRestSyncAt ? timeAgo(receipts.ingestion.lastRestSyncAt) : 'not yet synced'}; sequence {receipts.ingestion.sequenceCaughtUp ? 'caught up' : 'behind'}.
            </p>
          </>
        )}
      </Section>

      <Section title="Data freshness and coverage">
        <dl className="grid grid-cols-2 divide-border sm:grid-cols-4 sm:divide-x [&>div]:px-4 [&>div]:py-3">
          <div><dt className="text-xs text-text-muted">Latest reported activity</dt><dd className="mt-1 font-data text-sm tabular-nums">{data?.freshness.latestActivityAt ? timeAgo(data.freshness.latestActivityAt) : 'No events yet'}</dd></div>
          <div><dt className="text-xs text-text-muted">Latest page-load bucket</dt><dd className="mt-1 font-data text-sm tabular-nums">{formatPageViewHour(data?.freshness.latestPageViewHour)}</dd></div>
          <div><dt className="text-xs text-text-muted">Events received</dt><dd className="mt-1 font-data text-sm tabular-nums">{num(data?.freshness.reportedEvents ?? 0)}</dd><dd className="text-[11px] text-text-dim">{num(data?.freshness.browserReportedEvents ?? 0)} browser reports · {num(data?.freshness.serverRecordedEvents ?? 0)} server events</dd></div>
          <div><dt className="text-xs text-text-muted">Wallet reports without signed-in match</dt><dd className="mt-1 font-data text-sm tabular-nums">{num(data?.freshness.unverifiedWalletEvents ?? 0)}</dd><dd className="text-[11px] text-text-dim">of {num(data?.freshness.walletEvents ?? 0)} browser-reported events</dd></div>
        </dl>
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">Telemetry is sent by the browser and can be missed or altered. Use Polymarket account records to confirm executed orders, fills, fees, and positions.</p>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        {(['pageViews', 'activeWallets', 'volume', 'orders'] as const).map((k) => (
          <Section key={k} title={{ pageViews: 'Page views', activeWallets: 'Active reported wallets', volume: 'Reported fill volume', orders: 'Reported orders placed' }[k]}>
            {!data ? <div className="p-4"><Skeleton className="h-40 w-full" /></div> : (
              <AreaChart title={`Per ${bucket}`} bucket={bucket} format={k === 'volume' ? fmtUsd : (v) => Math.round(v).toLocaleString()}
                points={data.series.map((s) => ({ t: s.t, v: s[k] }))} />
            )}
          </Section>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Funnel (unique wallets)">{data ? <Funnel steps={data.funnel} /> : <div className="p-4"><Skeleton className="h-32 w-full" /></div>}</Section>
        <Section title="Why orders failed">{data ? <RankBars rows={data.failures.map((f) => ({ label: f.reason, value: f.count }))} empty="No failed orders in this period." /> : <div className="p-4"><Skeleton className="h-32 w-full" /></div>}</Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Section title="Wallet activity by first recorded week">{data ? <><RetentionGrid rows={data.retention} /><p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">A cohort starts with a wallet’s first event in retained activity history; a return is any reported event. Wallet-linked events older than 12 months are removed, so this is not a lifetime retention measure.</p></> : <div className="p-4"><Skeleton className="h-32 w-full" /></div>}</Section>
        <Section title="Top markets by reported activity">
          {!data ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : data.markets.length === 0 ? <p className="px-4 py-6 text-center text-sm text-text-muted">No fills in this period.</p> : (
            <table className="data-table w-full text-xs">
              <thead className="text-text-muted"><tr className="border-b border-border">{['Market', 'Reported volume', 'Reported fills', 'Wallets'].map((h, i) => <th key={h} scope="col" className={clsx('px-4 py-2 font-medium', i ? 'text-right' : 'text-left')}>{h}</th>)}</tr></thead>
              <tbody className="font-data tabular-nums">
                {data.markets.map((m) => (
                  <tr key={m.market} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-1.5 font-sans font-medium">{m.market}</td>
                    <td className="px-4 py-1.5 text-right">{fmtUsd(m.volume)}</td>
                    <td className="px-4 py-1.5 text-right">{m.fills}</td>
                    <td className="px-4 py-1.5 text-right">{m.traders}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>

      <Section title="Live activity">
        {!data ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : data.recent.length === 0 ? <p className="px-4 py-6 text-center text-sm text-text-muted">Nothing yet. Events appear here as people use PerpsX.</p> : (
          <ul className="max-h-[420px] divide-y divide-border overflow-y-auto text-xs">
            {data.recent.map((e, i) => (
              <li key={`${e.at}-${i}`} className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2">
                <time dateTime={e.at} className="font-data text-text-dim">{timeAgo(e.at)}</time>
                <span className="min-w-0 truncate">
                  <span className={clsx(e.type === 'order_failed' && 'text-red')}>{EVENT_TEXT[e.type] ?? e.type}</span>
                  <span className="text-text-dim"> · {e.source === 'app_server' ? 'PerpsX server event' : 'Browser report'}</span>
                  {e.market && <span className="text-text-muted"> · {e.market}{e.side ? ` ${e.side}` : ''}</span>}
                  {e.reason && <span className="text-text-dim"> · {e.reason.replace(/_/g, ' ')}</span>}
                  {e.address && <span className="ml-2 font-data text-text-dim" title={isOperator ? 'Operator-only user detail; access is audited' : 'Wallet identifier masked by default'}>
                    {isOperator ? <button type="button" onClick={() => onOpenUser(e.address!)} className="underline-offset-2 hover:text-white hover:underline focus-ring">{shortAddr(e.address)}</button> : shortAddr(e.address)}
                    {e.verified && <CheckCircle2 aria-label="signed-in wallet match; not venue verified" size={11} className="ml-0.5 inline text-green" />}
                  </span>}
                </span>
                <span className="font-data tabular-nums text-text-muted">{e.notionalUsd != null ? fmtUsd(e.notionalUsd) : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function ReceiptKpi({ label, value }: { label: string; value: string }) {
  return <div className="px-4 py-3">
    <dt className="text-xs text-text-muted">{label}</dt>
    <dd className="mt-2 font-data text-lg font-semibold tabular-nums">{value}</dd>
  </div>;
}
