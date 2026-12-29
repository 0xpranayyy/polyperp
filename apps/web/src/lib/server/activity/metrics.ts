import type { Db } from '../rewards/db';

/** Team dashboard numbers from activity_events and page_views, for one period and the one before it. */
export type Period = '24h' | '7d' | '30d';
export const PERIODS: Record<Period, { ms: number; bucket: 'hour' | 'day'; buckets: number }> = {
  '24h': { ms: 24 * 3_600_000, bucket: 'hour', buckets: 24 },
  '7d': { ms: 7 * 86_400_000, bucket: 'day', buckets: 7 },
  '30d': { ms: 30 * 86_400_000, bucket: 'day', buckets: 30 },
};

export interface Kpis {
  pageViews: number;
  walletsConnected: number;
  activeTraders: number;
  /** First order observed for these wallets in the retained event history. */
  firstObservedTraders: number;
  ordersPlaced: number;
  ordersFailed: number;
  fills: number;
  volume: number;
  deposits: number;
  depositUsd: number;
  withdrawals: number;
  withdrawalUsd: number;
}

export interface SeriesPoint { t: string; pageViews: number; activeWallets: number; volume: number; orders: number }

export interface ActivityOverview {
  period: Period;
  since: string;
  windowEnd: string;
  generatedAt: string;
  freshness: { latestActivityAt: string | null; latestPageViewHour: string | null; reportedEvents: number; browserReportedEvents: number; serverRecordedEvents: number; walletEvents: number; unverifiedWalletEvents: number };
  sessionHealth: { opened: number; renewed: number; failed: number; browserReported: number; serverRecorded: number; latestFailureAt: string | null; failureReasons: { reason: string; count: number }[] };
  current: Kpis;
  previous: Kpis;
  series: SeriesPoint[];
  funnel: { step: string; value: number }[];
  failures: { reason: string; count: number }[];
  markets: { market: string; volume: number; fills: number; traders: number }[];
  recent: { at: string; type: string; source: 'browser_reported' | 'app_server'; identityKind: string; address: string | null; verified: boolean; market: string | null; side: string | null; notionalUsd: number | null; reason: string | null }[];
  retention: { week: string; size: number; weeks: (number | null)[] }[];
  verifiedShare: number | null;
}

const n = (v: unknown) => Number(v ?? 0);

async function kpis(db: Db, from: Date, to: Date): Promise<Kpis> {
  const [r] = await db.query<Record<string, unknown>>(
    `select
       count(distinct address) filter (where type = 'wallet_connected') as wallets,
       count(distinct address) filter (where type in ('order_placed', 'order_filled')) as traders,
       count(*) filter (where type = 'order_placed') as placed,
       count(*) filter (where type = 'order_failed') as failed,
       count(*) filter (where type = 'order_filled') as fills,
       coalesce(sum(notional_usd) filter (where type = 'order_filled'), 0) as volume,
       count(*) filter (where type = 'deposit') as deposits,
       coalesce(sum(notional_usd) filter (where type = 'deposit'), 0) as deposit_usd,
       count(*) filter (where type = 'withdrawal') as withdrawals,
       coalesce(sum(notional_usd) filter (where type = 'withdrawal'), 0) as withdrawal_usd
     from activity_events where at >= $1 and at < $2`, [from, to]);
  const [fresh] = await db.query<{ c: unknown }>(
    `select count(*) as c from (
       select address, min(at) as first from activity_events
       where address is not null and type in ('order_placed', 'order_filled') group by address
     ) f where first >= $1 and first < $2`, [from, to]);
  const [pv] = await db.query<{ c: unknown }>('select coalesce(sum(count), 0) as c from page_views where hour >= $1 and hour < $2', [from, to]);
  return {
    pageViews: n(pv.c), walletsConnected: n(r.wallets), activeTraders: n(r.traders), firstObservedTraders: n(fresh.c),
    ordersPlaced: n(r.placed), ordersFailed: n(r.failed), fills: n(r.fills), volume: n(r.volume),
    deposits: n(r.deposits), depositUsd: n(r.deposit_usd), withdrawals: n(r.withdrawals), withdrawalUsd: n(r.withdrawal_usd),
  };
}

/** Full UTC buckets that reconcile exactly to the selected KPI window. */
export function bucketStarts(period: Period, now: number): Date[] {
  const { bucket, buckets } = PERIODS[period];
  const end = new Date(now);
  if (bucket === 'hour') end.setUTCMinutes(0, 0, 0); else end.setUTCHours(0, 0, 0, 0);
  const step = bucket === 'hour' ? 3_600_000 : 86_400_000;
  return Array.from({ length: buckets }, (_, i) => new Date(end.getTime() - (buckets - i) * step));
}

export async function activityOverview(db: Db, period: Period, now = Date.now()): Promise<ActivityOverview> {
  const { ms, bucket } = PERIODS[period];
  const to = new Date(now);
  if (bucket === 'hour') to.setUTCMinutes(0, 0, 0); else to.setUTCHours(0, 0, 0, 0);
  const from = new Date(to.getTime() - ms);
  const prevFrom = new Date(from.getTime() - ms);
  const starts = bucketStarts(period, now);
  const seriesFrom = starts[0];
  const trunc = bucket === 'hour'
    ? "date_trunc('hour', at at time zone 'UTC') at time zone 'UTC'"
    : "date_trunc('day', at at time zone 'UTC') at time zone 'UTC'";

  const [current, previous, series, pv, funnel, failures, markets, recent, retention, verified, freshness, sessionEvents, sessionFailures] = await Promise.all([
    kpis(db, from, to),
    kpis(db, prevFrom, from),
    db.query<{ t: Date | string; wallets: unknown; volume: unknown; orders: unknown }>(
      `select ${trunc} as t, count(distinct address) as wallets,
              coalesce(sum(notional_usd) filter (where type = 'order_filled'), 0) as volume,
              count(*) filter (where type = 'order_placed') as orders
       from activity_events where at >= $1 and at < $2 group by 1`, [seriesFrom, to]),
    db.query<{ t: Date | string; c: unknown }>(
      `select ${bucket === 'hour' ? 'hour' : "date_trunc('day', hour at time zone 'UTC') at time zone 'UTC'"} as t, sum(count) as c
       from page_views where hour >= $1 and hour < $2 group by 1`, [seriesFrom, to]),
    db.query<Record<string, unknown>>(
      `select count(distinct address) filter (where type = 'wallet_connected') as connected,
              count(distinct address) filter (where type = 'order_placed') as placed,
              count(distinct address) filter (where type = 'order_filled') as filled
       from activity_events where at >= $1 and at < $2`, [from, to]),
    db.query<{ reason: string | null; c: unknown }>(
      `select coalesce(reason, 'unknown') as reason, count(*) as c from activity_events
       where type = 'order_failed' and at >= $1 and at < $2 group by 1 order by 2 desc limit 8`, [from, to]),
    db.query<{ market: string; volume: unknown; fills: unknown; traders: unknown }>(
      `select market, sum(notional_usd) as volume, count(*) as fills, count(distinct address) as traders
       from activity_events where type = 'order_filled' and at >= $1 and at < $2 and market is not null
       group by market order by 2 desc nulls last limit 10`, [from, to]),
    db.query<{ at: Date | string; type: string; source: 'browser_reported' | 'app_server'; identity_kind: string; address: string | null; verified: boolean; market: string | null; side: string | null; notional_usd: unknown; reason: string | null }>(
      'select at, type, source, identity_kind, address, verified, market, side, notional_usd, reason from activity_events order by at desc, id desc limit 40'),
    retentionCohorts(db, now),
    db.query<{ share: unknown }>(
      `select case when count(*) = 0 then null else (count(*) filter (where identity_kind = 'wallet_matched'))::float / count(*) end as share
       from activity_events where source = 'browser_reported' and at >= $1 and at < $2 and address is not null`, [from, to]),
    db.query<{ latest_activity: Date | string | null; latest_page_view: Date | string | null; reported: unknown; browser_reported: unknown; app_server: unknown; wallet_events: unknown; unverified_wallet_events: unknown }>(
      `select
         (select max(at) from activity_events) as latest_activity,
         (select max(hour) from page_views) as latest_page_view,
         (select count(*) from activity_events where at >= $1 and at < $2) as reported,
         (select count(*) from activity_events where source = 'browser_reported' and at >= $1 and at < $2) as browser_reported,
         (select count(*) from activity_events where source = 'app_server' and at >= $1 and at < $2) as app_server,
         (select count(*) from activity_events where source = 'browser_reported' and at >= $1 and at < $2 and address is not null) as wallet_events,
         (select count(*) from activity_events where source = 'browser_reported' and at >= $1 and at < $2 and address is not null and identity_kind <> 'wallet_matched') as unverified_wallet_events`, [from, to]),
    db.query<{ opened: unknown; renewed: unknown; failed: unknown; browser_reported: unknown; server_recorded: unknown; latest_failure: Date | string | null }>(
      `select
         count(*) filter (where type = 'session_opened') as opened,
         count(*) filter (where type = 'session_renewed') as renewed,
         count(*) filter (where type = 'session_failed') as failed,
         count(*) filter (where source = 'browser_reported') as browser_reported,
         count(*) filter (where source = 'app_server') as server_recorded,
         max(at) filter (where type = 'session_failed') as latest_failure
       from activity_events where type in ('session_opened','session_renewed','session_failed') and at >= $1 and at < $2`, [from, to]),
    db.query<{ reason: string | null; c: unknown }>(
      `select coalesce(reason, 'unknown') as reason, count(*) as c from activity_events
       where type = 'session_failed' and at >= $1 and at < $2 group by 1 order by 2 desc limit 8`, [from, to]),
  ]);

  const key = (t: Date | string) => new Date(t).getTime();
  const seriesMap = new Map(series.map((s) => [key(s.t), s]));
  const pvMap = new Map(pv.map((p) => [key(p.t), n(p.c)]));
  const f = funnel[0] ?? {};
  return {
    period,
    since: from.toISOString(),
    windowEnd: to.toISOString(),
    generatedAt: new Date(now).toISOString(),
    freshness: {
      latestActivityAt: freshness[0]?.latest_activity ? new Date(freshness[0].latest_activity).toISOString() : null,
      latestPageViewHour: freshness[0]?.latest_page_view ? new Date(freshness[0].latest_page_view).toISOString() : null,
      reportedEvents: n(freshness[0]?.reported),
      browserReportedEvents: n(freshness[0]?.browser_reported),
      serverRecordedEvents: n(freshness[0]?.app_server),
      walletEvents: n(freshness[0]?.wallet_events),
      unverifiedWalletEvents: n(freshness[0]?.unverified_wallet_events),
    },
    sessionHealth: {
      opened: n(sessionEvents[0]?.opened),
      renewed: n(sessionEvents[0]?.renewed),
      failed: n(sessionEvents[0]?.failed),
      browserReported: n(sessionEvents[0]?.browser_reported),
      serverRecorded: n(sessionEvents[0]?.server_recorded),
      latestFailureAt: sessionEvents[0]?.latest_failure ? new Date(sessionEvents[0].latest_failure).toISOString() : null,
      failureReasons: sessionFailures.map((row) => ({ reason: row.reason ?? 'unknown', count: n(row.c) })),
    },
    current,
    previous,
    series: starts.map((s) => {
      const row = seriesMap.get(s.getTime());
      return { t: s.toISOString(), pageViews: pvMap.get(s.getTime()) ?? 0, activeWallets: n(row?.wallets), volume: n(row?.volume), orders: n(row?.orders) };
    }),
    funnel: [
      { step: 'Page views', value: current.pageViews },
      { step: 'Wallets connected', value: n(f.connected) },
      { step: 'Placed an order', value: n(f.placed) },
      { step: 'Got a fill', value: n(f.filled) },
    ],
    failures: failures.map((r) => ({ reason: r.reason ?? 'unknown', count: n(r.c) })),
    markets: markets.map((m) => ({ market: m.market, volume: n(m.volume), fills: n(m.fills), traders: n(m.traders) })),
    recent: recent.map((r) => ({ at: new Date(r.at).toISOString(), type: r.type, source: r.source, identityKind: r.identity_kind, address: r.address, verified: r.verified, market: r.market, side: r.side, notionalUsd: r.notional_usd == null ? null : n(r.notional_usd), reason: r.reason })),
    retention,
    verifiedShare: verified[0]?.share == null ? null : n(verified[0].share),
  };
}

/**
 * Weekly cohorts by a wallet's first activity, last 8 weeks. weeks[k] is the
 * share of the cohort active again k+1 weeks later; null when that week has
 * not happened yet.
 */
export async function retentionCohorts(db: Db, now = Date.now(), weeksBack = 8): Promise<ActivityOverview['retention']> {
  const thisWeek = new Date(now);
  thisWeek.setUTCHours(0, 0, 0, 0);
  thisWeek.setUTCDate(thisWeek.getUTCDate() - ((thisWeek.getUTCDay() + 6) % 7));
  const cohortFrom = new Date(thisWeek.getTime() - (weeksBack - 1) * 7 * 86_400_000);
  const rows = await db.query<{ cohort: string; offset: unknown; users: unknown }>(
    `with candidate_wallets as materialized (
       select distinct address from activity_events
       where address is not null and at >= $1 and at <= $2
     ), firsts as (
       select e.address, date_trunc('week', min(e.at) at time zone 'UTC') as cohort
       from activity_events e join candidate_wallets c using (address)
       group by e.address
     ), weeks as (
       select distinct address, date_trunc('week', at at time zone 'UTC') as wk
       from activity_events
       where address is not null and at >= $1 and at <= $2
     )
     select to_char(f.cohort, 'YYYY-MM-DD') as cohort, ((extract(epoch from w.wk - f.cohort) / 604800)::int) as "offset", count(distinct w.address) as users
     from firsts f join weeks w using (address)
     where f.cohort >= $1::date and f.cohort < ($2::date + interval '1 week')
     group by f.cohort, 2`, [cohortFrom, new Date(now)]);
  const byCohort = new Map<string, Map<number, number>>();
  for (const r of rows) {
    const k = r.cohort;
    if (!byCohort.has(k)) byCohort.set(k, new Map());
    byCohort.get(k)!.set(n(r.offset), n(r.users));
  }
  return [...byCohort.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).map(([week, m]) => {
    const size = m.get(0) ?? 0;
    const age = Math.floor((thisWeek.getTime() - Date.parse(`${week}T00:00:00Z`)) / 604_800_000);
    return { week, size, weeks: [1, 2, 3, 4].map((k) => (k > age ? null : size ? (m.get(k) ?? 0) / size : 0)) };
  });
}
