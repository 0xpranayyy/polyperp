import type { Db } from './rewards/db';

type Reader = Pick<Db, 'query'>;
type Fill = { trade: string; oid: string | null; side: string; market: string; at: string; rate: string | null };
type Receipt = { trade: string; oid: string; side: string; rate: string; fee: string; correct: boolean };
export type Coverage = Awaited<ReturnType<typeof fillCoverage>>;

export async function fillCoverage(activity: Reader, ledger: Reader, range: { start: string | null; end: string }, sync?: string | null) {
  // Never infer an execution from an order acknowledgement. Other venues' account
  // fills can appear in the same history, so only flag orders linked by wallet + ID.
  const rows = await activity.query<Fill>(`
    with placements as (
      select address, split_part(ref, ':', 4) oid, max(split_part(ref, ':', 5)) rate
      from activity_events where source='browser_reported' and type='order_placed'
        and verified and ref like '%:op:%' and split_part(ref, ':', 4) ~ '^[0-9]{1,24}$'
      group by address, split_part(ref, ':', 4)
    )
    select split_part(f.ref, ':', 3) trade, substring(f.reason from 5) oid,
      f.side, f.market, f.at, p.rate
    from activity_events f left join placements p
      on p.address=f.address and f.reason='oid_' || p.oid
    where f.source='browser_reported' and f.type='order_filled' and f.verified
      and ($1::timestamptz is null or f.at >= $1) and f.at < $2
    order by f.at desc, f.id desc limit 5001`, [range.start, range.end]);
  const fills = rows.slice(0, 5000);
  const receipts = fills.length ? await ledger.query<Receipt>(`
    select trade_id::text trade, order_id::text oid, case when buy then 'buy' else 'sell' end side,
      fee_rate::text rate, builder_fee::text fee, builder_fee=trunc(notional*fee_rate,6) correct
    from perps_builder_earnings where trade_id::text in
      (select jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(fills.map(f => f.trade))]) : [];
  const lookup = new Map(receipts.map(r => [[r.trade,r.oid,r.side].join(':'), r]));
  const now = Date.parse(range.end);
  const synced = Date.parse(sync ?? '');
  const issues: { trade: string; order: string; market: string; at: string; reason: string }[] = [];
  let matched = 0, pending = 0, unlinked = 0;
  for (const f of fills) {
    if (!f.oid || !f.rate || !/^\d+$/.test(f.trade)) { unlinked++; continue; }
    const receipt = lookup.get([f.trade,f.oid,f.side].join(':'));
    if (!receipt && !(synced >= Date.parse(f.at) + 15 * 60000 && now - synced <= 600000)) {
      pending++;
      continue;
    }
    const reason = !receipt ? 'Receipt missing' : Number(receipt.rate) !== Number(f.rate) ? 'Rate mismatch'
      : !receipt.correct ? 'Fee mismatch' : Number(receipt.fee) === 0 ? 'Zero fee' : null;
    if (reason) issues.push({ trade: f.trade, order: f.oid, market: f.market, at: f.at, reason });
    else matched++;
  }
  return { matched, pending, unlinked, review: issues.length, issues: issues.slice(0,20), truncated: rows.length > 5000 };
}
