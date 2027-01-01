import type { Db } from './rewards/db';

type Reader = Pick<Db, 'query'>;
type Fill = { nearby: boolean; diagnostic: boolean; observed: boolean; linked: boolean; tagged: boolean; active: boolean; claimed: boolean; legacy: boolean; charged: string | null; trade: string; oid: string | null; side: string; market: string; at: string; rate: string | null };
type Receipt = { trade: string; oid: string; side: string; rate: string; fee: string; correct: boolean };
export type Coverage = Awaited<ReturnType<typeof fillCoverage>>;

export async function fillCoverage(activity: Reader, ledger: Reader, range: { start: string | null; end: string }, sync?: string | null) {
  // Never infer an execution from an order acknowledgement. Other venues' account
  // fills can appear in the same history, so only flag orders linked by wallet + ID.
  const [scan] = await activity.query<{ accounts: number; delayed: number; errors: number }>(`
    select count(*)::int accounts, count(*) filter(where synced is null or synced<now()-interval '15 minutes')::int delayed,
      count(*) filter(where failed)::int errors from venue_scan where attempted is null or attempted>now()-interval '1 day'`);
  const rows = await activity.query<Fill>(`
    with placements as (
      select address, split_part(ref, ':', 4) oid, max(split_part(ref, ':', 5)) rate
      from activity_events where source='browser_reported' and type='order_placed'
        and verified and ref like '%:op:%' and split_part(ref, ':', 4) ~ '^[0-9]{1,24}$'
      group by address, split_part(ref, ':', 4)
    ), history as (
      select distinct h.address,split_part(h.ref, ':', 3) oid from activity_events h
      join activity_events a on a.address=h.address and a.ref=h.address || ':op:' || split_part(h.ref, ':', 4)
      where h.type='integration_health' and h.verified and h.ref like '%:history:%'
        and a.verified and a.type='order_placed' and split_part(h.ref, ':', 4) ~ '^[a-fA-F0-9]{32}$'
    ), tags as (
      select address,split_part(ref, ':', 3) oid,split_part(ref, ':', 4) trade
      from activity_events where type='integration_health' and verified and ref like '%:tag:%'
        and split_part(ref, ':', 5)=$3 and split_part(ref, ':', 6) ~ '^0[.][0-9]{12}$'
      group by 1,2,3
    ), observed as (
      select address,trade,oid,side,market,at,charged::text charged from venue_fill
        where ($1::timestamptz is null or at >= $1) and at < $2
      union all
      select f.address,split_part(f.ref, ':', 3),substring(f.reason from 5),f.side,f.market,f.at,null
      from activity_events f where f.source='browser_reported' and f.type='order_filled' and f.verified
        and ($1::timestamptz is null or f.at >= $1) and f.at < $2
        and not exists(select 1 from venue_fill v where v.address=f.address and v.trade=split_part(f.ref, ':', 3) and v.side=f.side)
    )
    select f.trade,f.oid,f.side,f.market,f.at,f.charged,p.rate,h.oid is not null linked,t.oid is not null tagged,
      exists(select 1 from activity_events a where a.address=f.address and a.type='order_placed'
        and a.verified and a.at between f.at-interval '1 minute' and f.at+interval '1 minute') nearby,
      exists(select 1 from perps_order_diagnostics d where d.wallet=f.address
        and d.received_at between f.at-interval '1 minute' and f.at+interval '1 minute'
        and d.diagnostic->>'submitted'='true') diagnostic,
      exists(select 1 from activity_events a where a.address=f.address and a.type='order_filled'
        and a.verified and split_part(a.ref, ':', 3)=f.trade) observed,
      exists(select 1 from perpsx_trading_sessions s where s.account_wallet=f.address
        and f.at between s.created_at and least(s.expires_at,s.revoked_at)) active,
      exists(select 1 from activity_events a where a.address=f.address and a.type='order_placed'
        and not a.verified and split_part(a.ref, ':', 4)=f.oid) claimed,
      exists(select 1 from activity_events a where a.address=f.address and a.type='order_placed'
        and a.verified and a.at between f.at-interval '30 days' and f.at+interval '1 minute'
        and a.ref like '%:op:%' and split_part(a.ref, ':', 4)='') legacy
    from observed f left join placements p on p.address=f.address and p.oid=f.oid
    left join history h on h.address=f.address and h.oid=f.oid
    left join tags t on t.address=f.address and t.oid=f.oid and t.trade=f.trade
    order by f.at desc,f.trade desc limit 5001`, [range.start, range.end, process.env.PERPS_BUILDER_ADDRESS?.trim().toLowerCase() || 'disabled']);
  const fills = rows.slice(0, 5000);
  const receipts = fills.length ? await ledger.query<Receipt>(`
    select trade_id::text trade, order_id::text oid, case when buy then 'buy' else 'sell' end side,
      fee_rate::text rate, builder_fee::text fee, builder_fee=trunc(notional*fee_rate,6) correct
    from perps_builder_earnings where trade_id::text in
      (select jsonb_array_elements_text($1::text::jsonb))`, [JSON.stringify(fills.map(f => f.trade))]) : [];
  const lookup = new Map(receipts.map(r => [[r.trade,r.oid,r.side].join(':'), r]));
  const now = Date.parse(range.end);
  const synced = Date.parse(sync ?? '');
  const issues: { trade: string; order: string; market: string; at: string; reason: string }[] = [];
  const unresolved: { trade: string; order: string; market: string; at: string; reason: string }[] = [];
  const evidence = { activeLegacy: 0, activeNearby: 0, activeDiagnostic: 0, activeObserved: 0, activeBeforeTracking: 0, activeBuys: 0, activeOrders: 0, noFee: 0, charged: 0, unknown: 0, duringSession: 0, unverifiedOrder: 0, legacyPlacement: 0, recovered: 0 };
  const activeOrders = new Set<string>();
  let matched = 0, pending = 0, unlinked = 0;
  for (const f of fills) {
    const valid = !!f.oid && /^\d+$/.test(f.trade);
    const receipt = lookup.get([f.trade,f.oid,f.side].join(':'));
    if (!valid || (!receipt && !f.rate && !f.linked && !f.tagged)) {
      unlinked++;
      const fee = f.charged === null ? 'unknown' : Number(f.charged) === 0 ? 'noFee' : 'charged';
      evidence[fee]++;
      if (f.active) {
        evidence.duringSession++;
        if (f.legacy) evidence.activeLegacy++;
        if (f.nearby) evidence.activeNearby++;
        if (f.diagnostic) evidence.activeDiagnostic++;
        if (f.observed) evidence.activeObserved++;
        if (f.side === 'buy') evidence.activeBuys++;
        if (Date.parse(f.at) < Date.parse('2026-12-31T07:31:20Z')) evidence.activeBeforeTracking++;
        if (f.oid) activeOrders.add(f.oid);
        evidence.activeOrders = activeOrders.size;
      }
      if (f.claimed) evidence.unverifiedOrder++;
      if (f.legacy) evidence.legacyPlacement++;
      if (unresolved.length < 20) unresolved.push({ trade: f.trade, order: f.oid || 'unknown', market: f.market, at: f.at,
        reason: [fee === 'unknown' ? 'Fee unknown' : fee === 'charged' ? 'Builder fee charged' : 'Zero builder fee',
          f.claimed ? 'unverified order report' : 'no verified order link', f.active ? 'during session' : 'outside recorded sessions'].join(' · ') });
      continue;
    }
    if (!f.rate && (f.linked || f.tagged)) evidence.recovered++;
    if (!receipt && !(synced >= Date.parse(f.at) + 15 * 60000 && now - synced <= 600000)) {
      pending++;
      continue;
    }
    const reason = f.rate === 'untagged' && !receipt ? 'Protective order submitted without builder tag' : !receipt ? (f.charged !== null && Number(f.charged) === 0 ? 'No builder fee or receipt' : 'Receipt missing')
      : f.charged !== null && Number(f.charged) !== Number(receipt.fee) ? 'Venue fee mismatch'
      : f.rate && f.rate !== 'untagged' && Number(receipt.rate) !== Number(f.rate) ? 'Rate mismatch'
      : !receipt.correct ? 'Fee mismatch' : Number(receipt.fee) === 0 ? 'Zero fee' : null;
    if (reason) issues.push({ trade: f.trade, order: f.oid!, market: f.market, at: f.at, reason });
    else matched++;
  }
  return { evidence, unresolved, scan, venue: fills.filter(f => f.charged !== null).length, matched, pending, unlinked, review: issues.length, issues: issues.slice(0,20), truncated: rows.length > 5000 };
}
