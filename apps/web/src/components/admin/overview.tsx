'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { CheckCircle2 } from 'lucide-react';
import { fmtUsd } from '@/lib/format-market';
import { Card, Skeleton, Tabs } from '@/components/ui';
import { AreaChart, Funnel, Kpi, RankBars, RetentionGrid } from './charts';
import { Section, shortAddr, timeAgo } from './shared';

type Period = '24h' | '7d' | '30d';
interface Kpis { pageViews: number; walletsConnected: number; activeTraders: number; newTraders: number; ordersPlaced: number; ordersFailed: number; fills: number; volume: number; deposits: number; depositUsd: number; withdrawals: number; withdrawalUsd: number }
interface Overview {
  available: boolean; period: Period; generatedAt: string;
  freshness: { latestActivityAt: string | null; latestPageViewHour: string | null; reportedEvents: number; walletEvents: number; unverifiedWalletEvents: number };
  current: Kpis; previous: Kpis;
  series: { t: string; pageViews: number; activeWallets: number; volume: number; orders: number }[];
  funnel: { step: string; value: number }[];
  failures: { reason: string; count: number }[];
  markets: { market: string; volume: number; fills: number; traders: number }[];
  recent: { at: string; type: string; address: string | null; verified: boolean; market: string | null; side: string | null; notionalUsd: number | null; reason: string | null }[];
  retention: { week: string; size: number; weeks: (number | null)[] }[];
  verifiedShare: number | null;
}

const EVENT_TEXT: Record<string, string> = {
  wallet_connected: 'Connected a wallet', order_placed: 'Placed an order', order_failed: 'Order failed', order_filled: 'Fill',
  order_cancelled: 'Cancelled an order', position_closed: 'Closed a position', deposit: 'Deposited', withdrawal: 'Withdrew',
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

export function ActivityOverview({ onOpenUser }: { onOpenUser: (address: string) => void }) {
  const [period, setPeriod] = useState<Period>('7d');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async (p: Period) => {
    const res = await fetch(`/api/admin/activity?period=${p}`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (!res?.ok) { setError(true); return; }
    setError(false);
    setData(await res.json());
  }, []);
  useEffect(() => { setData(null); void load(period); const t = setInterval(() => void load(period), 30_000); return () => clearInterval(t); }, [period, load]);

  if (error && !data) return <Card><p className="text-sm text-text-muted">Could not load activity. <button className="underline" onClick={() => void load(period)}>Retry</button></p></Card>;
  if (data && !data.available) return <Card><p className="text-sm text-text-muted">Activity needs the database (DATABASE_URL).</p></Card>;

  const c = data?.current;
  const p = data?.previous;
  const bucket = period === '24h' ? 'hour' : 'day';
  const placedTotal = (k?: Kpis) => (k ? k.ordersPlaced + k.ordersFailed : 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs size="sm" label="Period" tabs={[{ id: '24h', label: 'Last 24 hours' }, { id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }]} active={period} onChange={(id) => setPeriod(id as Period)} />
        <span className="text-[11px] text-text-dim">Compared with the previous {period === '24h' ? '24 hours' : period === '7d' ? '7 days' : '30 days'} · refreshed {data?.generatedAt ? timeAgo(data.generatedAt) : '—'} · auto refresh 30 s</span>
      </div>

      <Section title="PerpsX activity">
        {!c || !p ? <div className="p-4"><Skeleton className="h-36 w-full" /></div> : (
          <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-6 [&>div]:border-b [&>div]:border-border lg:[&>div:nth-child(n+7)]:border-b-0">
            <Kpi label="Page views" value={num(c.pageViews)} current={c.pageViews} previous={p.pageViews} hint="Anonymous page loads; no cookies" />
            <Kpi label="Wallets connected" value={num(c.walletsConnected)} current={c.walletsConnected} previous={p.walletsConnected} />
            <Kpi label="Active traders" value={num(c.activeTraders)} current={c.activeTraders} previous={p.activeTraders} hint="Wallets that placed an order or got a fill" />
            <Kpi label="New traders" value={num(c.newTraders)} current={c.newTraders} previous={p.newTraders} hint="First order ever in this period" />
            <Kpi label="Volume (fills)" value={fmtUsd(c.volume)} current={c.volume} previous={p.volume} hint="Notional of reported fills" />
            <Kpi label="Fills" value={num(c.fills)} current={c.fills} previous={p.fills} />
            <Kpi label="Orders placed" value={num(c.ordersPlaced)} current={c.ordersPlaced} previous={p.ordersPlaced} />
            <Kpi label="Orders failed" value={num(c.ordersFailed)} current={c.ordersFailed} previous={p.ordersFailed} goodWhen="down" />
            <Kpi label="Failure rate" value={pct(c.ordersFailed, placedTotal(c))} current={placedTotal(c) ? c.ordersFailed / placedTotal(c) : 0} previous={placedTotal(p) ? p.ordersFailed / placedTotal(p) : 0} goodWhen="down" />
            <Kpi label="Deposits" value={fmtUsd(c.depositUsd)} current={c.depositUsd} previous={p.depositUsd} hint={`${c.deposits} deposits`} />
            <Kpi label="Withdrawals" value={fmtUsd(c.withdrawalUsd)} current={c.withdrawalUsd} previous={p.withdrawalUsd} goodWhen="down" hint={`${c.withdrawals} withdrawals`} />
            <Kpi label="Net flow" value={fmtUsd(c.depositUsd - c.withdrawalUsd)} current={c.depositUsd - c.withdrawalUsd} previous={p.depositUsd - p.withdrawalUsd} />
          </dl>
        )}
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">
          PerpsX app reports these events; fills and notional are not reconciled to Polymarket records. Page loads are anonymous counts, not unique visitors.
          {data?.verifiedShare != null && <> {Math.round(data.verifiedShare * 100)}% of address-linked events in this period came from a browser signed in as that wallet.</>}
        </p>
      </Section>

      <Section title="Data freshness and coverage">
        <dl className="grid grid-cols-2 divide-border sm:grid-cols-4 sm:divide-x [&>div]:px-4 [&>div]:py-3">
          <div><dt className="text-xs text-text-muted">Latest reported activity</dt><dd className="mt-1 font-data text-sm tabular-nums">{data?.freshness.latestActivityAt ? timeAgo(data.freshness.latestActivityAt) : 'No events yet'}</dd></div>
          <div><dt className="text-xs text-text-muted">Latest page-load bucket</dt><dd className="mt-1 font-data text-sm tabular-nums">{formatPageViewHour(data?.freshness.latestPageViewHour)}</dd></div>
          <div><dt className="text-xs text-text-muted">Events received</dt><dd className="mt-1 font-data text-sm tabular-nums">{num(data?.freshness.reportedEvents ?? 0)}</dd><dd className="text-[11px] text-text-dim">in selected {period} period</dd></div>
          <div><dt className="text-xs text-text-muted">Address-linked events without signed-in match</dt><dd className="mt-1 font-data text-sm tabular-nums">{num(data?.freshness.unverifiedWalletEvents ?? 0)}</dd><dd className="text-[11px] text-text-dim">of {num(data?.freshness.walletEvents ?? 0)} address-linked events</dd></div>
        </dl>
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">Telemetry is sent by the browser and can be missed or altered. Use Polymarket account records to confirm executed orders, fills, fees, and positions.</p>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        {(['pageViews', 'activeWallets', 'volume', 'orders'] as const).map((k) => (
          <Section key={k} title={{ pageViews: 'Page views', activeWallets: 'Active wallets', volume: 'Fill volume', orders: 'Orders placed' }[k]}>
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
        <Section title="Retention by first week">{data ? <RetentionGrid rows={data.retention} /> : <div className="p-4"><Skeleton className="h-32 w-full" /></div>}</Section>
        <Section title="Top markets on PerpsX">
          {!data ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : data.markets.length === 0 ? <p className="px-4 py-6 text-center text-sm text-text-muted">No fills in this period.</p> : (
            <table className="w-full text-xs">
              <thead className="text-text-muted"><tr className="border-b border-border">{['Market', 'Volume', 'Fills', 'Traders'].map((h, i) => <th key={h} scope="col" className={clsx('px-4 py-2 font-medium', i ? 'text-right' : 'text-left')}>{h}</th>)}</tr></thead>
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
                  {e.market && <span className="text-text-muted"> · {e.market}{e.side ? ` ${e.side}` : ''}</span>}
                  {e.reason && <span className="text-text-dim"> · {e.reason.replace(/_/g, ' ')}</span>}
                  {e.address && (
                    <button type="button" onClick={() => onOpenUser(e.address!)} className="ml-2 font-data text-text-dim underline-offset-2 hover:text-white hover:underline focus-ring">
                      {shortAddr(e.address)}{e.verified && <CheckCircle2 aria-label="signed in" size={11} className="ml-0.5 inline text-green" />}
                    </button>
                  )}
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
