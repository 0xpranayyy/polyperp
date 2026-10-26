import type { Db } from '../rewards/db';

/**
 * Roll expired activity into anonymous daily aggregates, then remove the
 * wallet-linked/raw rows in one transaction. A row lock makes overlapping
 * scheduled invocations safe and repeatable.
 */
export async function pruneActivity(db: Db): Promise<{ deleted: number; cutoff: string }> {
  const cutoff = new Date();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  return db.tx(async (tx) => {
    await tx.query('select singleton from activity_retention_state where singleton = true for update');
    const rows = await tx.query<{ deleted: number }>(
      `with expired as (
         delete from activity_events where at < $1
         returning at, source, type, market, side, notional_usd
       ), rolled as (
         select date_trunc('day', at at time zone 'UTC')::date as day, source, type,
           coalesce(market, '') || '|' || coalesce(side, '') as dimension_key,
           market, side, count(*)::bigint as event_count,
           coalesce(sum(notional_usd), 0)::numeric(38,2) as notional_usd
         from expired group by 1,2,3,4,5,6
       ), saved as (
         insert into activity_aggregate_daily (day, source, type, dimension_key, market, side, event_count, notional_usd)
         select day, source, type, dimension_key, market, side, event_count, notional_usd from rolled
         on conflict (day, source, type, dimension_key) do update set
           event_count = activity_aggregate_daily.event_count + excluded.event_count,
           notional_usd = activity_aggregate_daily.notional_usd + excluded.notional_usd,
           updated_at = now()
         returning event_count
       ) select coalesce((select sum(event_count)::int from rolled), 0) as deleted`, [cutoff.toISOString()],
    );
    const deleted = Number(rows[0]?.deleted ?? 0);
    await tx.query('update activity_retention_state set last_run_at = now(), last_deleted = $1 where singleton = true', [deleted]);
    return { deleted, cutoff: cutoff.toISOString() };
  });
}
