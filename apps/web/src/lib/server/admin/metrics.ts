import 'server-only';
import type { Db } from '../rewards/db';

export interface DayPoint { day: string; value: number }

export interface Growth {
  signups: DayPoint[];
  reportedVolume: DayPoint[];
  events: Record<string, DayPoint[]>;
  topTraders: { address: string; volume: number; fills: number }[];
  topReferrers: { address: string; referred: number }[];
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Last `days` UTC days, oldest first, with zeros for days without data. */
export function fillDays(rows: { day: string; value: number }[], days: number, now = Date.now()): DayPoint[] {
  const map = new Map(rows.map((r) => [r.day, r.value]));
  const out: DayPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(now - i * 86_400_000).toISOString().slice(0, 10);
    out.push({ day, value: map.get(day) ?? 0 });
  }
  return out;
}

export async function growthMetrics(db: Db, days = 30, now = Date.now()): Promise<Growth> {
  // Daily charts show UTC calendar days, including today's partial bucket.
  // Use that same boundary for every series instead of a rolling N*24h start.
  const firstDay = new Date(now);
  firstDay.setUTCHours(0, 0, 0, 0);
  firstDay.setUTCDate(firstDay.getUTCDate() - (days - 1));
  const since = firstDay.toISOString();
  const today = new Date(now).toISOString().slice(0, 10);
  const [signups, volume, events, traders, referrers] = await Promise.all([
    db.query<{ day: string; value: string | number }>(
      "select to_char(joined_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*) as value from rewards_accounts where joined_at >= $1 and joined_at <= $2 group by 1", [since, new Date(now)]),
    db.query<{ day: string; value: string | number }>(
      `select to_char(at at time zone 'UTC', 'YYYY-MM-DD') as day, sum(notional_usd) as value
       from activity_events where source = 'browser_reported' and type = 'order_filled'
         and at >= $1 and at <= $2 group by 1`, [since, new Date(now)]),
    db.query<{ day: string; type: string; value: string | number }>(
      'select day, type, count as value from ops_events where day >= $1 and day <= $2', [since.slice(0, 10), today]),
    db.query<{ address: string; volume: string | number; fills: string | number }>(
      `select address, sum(notional_usd) as volume, count(*) as fills from activity_events
       where source = 'browser_reported' and type = 'order_filled' and address is not null
         and at >= $1 and at <= $2 group by address order by 2 desc limit 10`,
      [new Date(now - 7 * 86_400_000), new Date(now)]),
    db.query<{ address: string; referred: string | number }>(
      'select referred_by as address, count(*) as referred from rewards_accounts where referred_by is not null group by 1 order by 2 desc limit 10'),
  ]);
  const num = (v: string | number) => Number(v);
  const byType = new Map<string, { day: string; value: number }[]>();
  for (const e of events) byType.set(e.type, [...(byType.get(e.type) ?? []), { day: e.day, value: num(e.value) }]);
  return {
    signups: fillDays(signups.map((r) => ({ day: r.day, value: num(r.value) })), days, now),
    reportedVolume: fillDays(volume.map((r) => ({ day: r.day, value: num(r.value) })), days, now),
    events: Object.fromEntries([...byType.entries()].map(([t, rows]) => [t, fillDays(rows, days, now)])),
    topTraders: traders.map((t) => ({ address: short(t.address), volume: num(t.volume), fills: num(t.fills) })),
    topReferrers: referrers.map((r) => ({ address: short(r.address), referred: num(r.referred) })),
  };
}
