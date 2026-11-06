import type { Db } from "../rewards/db";

export interface SourceEvent {
  source: string;
  sourceId: string;
  fingerprint: string;
  kind: "fill" | "deposit" | "withdrawal" | "order";
  asset: string;
  amount: string;
  fee?: string;
  builderFee?: string;
  orderId?: string;
  market?: string;
  buy?: boolean;
  occurredAt: string;
  evidence: Record<string, unknown>;
}
const decimal = /^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/;
export function validateEvent(e: SourceEvent) {
  if (
    !e ||
    !/^[a-z][a-z0-9_-]{0,63}$/.test(e.source) ||
    !e.sourceId ||
    e.sourceId.length > 200 ||
    !/^[0-9a-f]{64}$/.test(e.fingerprint) ||
    !["fill", "deposit", "withdrawal", "order"].includes(e.kind) ||
    !/^[A-Za-z0-9._-]{1,24}$/.test(e.asset) ||
    ![e.amount, e.fee ?? "0", e.builderFee ?? "0"].every(
      (n) => typeof n === "string" && decimal.test(n),
    ) ||
    !Number.isFinite(Date.parse(e.occurredAt)) ||
    Date.parse(e.occurredAt) > Date.now() + 300_000 ||
    !e.evidence ||
    typeof e.evidence !== "object" ||
    Object.keys(e.evidence).length === 0 ||
    JSON.stringify(e.evidence).length > 16_000
  )
    throw new Error("invalid_authoritative_event");
}
/** Server/worker-only adapter. Never exposed to browsers; caller must authenticate source ownership. */
export async function ingestEvent(db: Db, e: SourceEvent) {
  validateEvent(e);
  const values = [
    e.source,
    e.sourceId,
    e.fingerprint,
    e.kind,
    e.asset,
    e.amount,
    e.fee ?? "0",
    e.builderFee ?? "0",
    e.orderId ?? null,
    e.market ?? null,
    e.buy ?? null,
    new Date(e.occurredAt).toISOString(),
    JSON.stringify(e.evidence),
  ];
  const rows = await db.query(
    `insert into affiliate_events(source,source_id,fingerprint,kind,asset,amount,fee,builder_fee,order_id,market,buy,occurred_at,evidence)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) on conflict(source,source_id) do nothing returning id`,
    values,
  );
  if (!rows.length) {
    const [match] = await db.query(
      `select id from affiliate_events where source=$1 and source_id=$2 and fingerprint=$3 and kind=$4 and asset=$5
      and amount=$6::numeric and fee=$7::numeric and builder_fee=$8::numeric and order_id is not distinct from $9::text
      and market is not distinct from $10::text and buy is not distinct from $11::boolean and occurred_at=$12::timestamptz and evidence=$13::jsonb`,
      values,
    );
    if (!match) throw new Error("source_identity_payload_conflict");
  }
  return rows.length > 0;
}

/** Poll immutable receipts by received_at/earning_id using an anti-join: sequence can arrive out of order. */
export async function importReceipts(db: Db, limit = 500) {
  return db.tx(async (tx) => {
    const rows = await tx.query<{ earning_id: string }>(
      `insert into affiliate_events(source,source_id,fingerprint,kind,asset,amount,fee,builder_fee,order_id,market,buy,occurred_at,evidence)
      select 'builder_receipts',b.earning_id,b.trader_fingerprint,'fill',b.fee_asset,b.notional,b.total_fee,b.builder_fee,b.order_id,b.instrument_id::text,b.buy,b.occurred_at,
        jsonb_build_object('earningId',b.earning_id,'tradeId',b.trade_id,'sequence',b.sequence)
      from perps_builder_earnings b where not exists(select 1 from affiliate_events e where e.source='builder_receipts' and e.source_id=b.earning_id)
      order by b.received_at,b.earning_id limit $1 on conflict(source,source_id) do nothing returning source_id as earning_id`,
      [Math.min(5000, Math.max(1, limit))],
    );
    await tx.query(
      `insert into affiliate_checkpoints(source,cursor) values('builder_receipts',$1)
      on conflict(source) do update set cursor=affiliate_checkpoints.cursor+excluded.cursor,updated_at=now()`,
      [rows.length],
    );
    return rows.length;
  });
}

/** SKIP LOCKED plus a transaction per event makes crashes/restarts exactly-once at the projection boundary. */
export async function processEvents(db: Db, limit = 100) {
  let processed = 0,
    failed = 0,
    waiting = 0;
  for (let n = 0; n < Math.min(5000, limit); n++) {
    const result = await db.tx(async (tx) => {
      const [e] = await tx.query<{
        id: number;
        fingerprint: string;
        occurred_at: string;
        attempts: number;
      }>(`select id,fingerprint,occurred_at,attempts from affiliate_events
        where processed_at is null and not dead_letter and next_attempt_at<=now() order by id for update skip locked limit 1`);
      if (!e) return "empty";
      try {
        return await tx.tx(async (step) => {
          const [r] = await step.query<{
            id: number;
            partner_id: number;
            campaign_id: number;
            registered_at: string;
          }>(
            `select f.id,f.partner_id,f.campaign_id,f.registered_at
            from affiliate_referrals f join affiliate_user_wallets w on w.referral_id=f.id where w.fingerprint=$1`,
            [e.fingerprint],
          );
          if (!r) {
            // Non-referred users are expected. Retain for later attribution/backfill without burning retries.
            await step.query(
              "update affiliate_events set next_attempt_at=now()+interval '1 hour' where id=$1",
              [e.id],
            );
            return "waiting";
          }
          if (
            new Date(e.occurred_at).getTime() >=
            new Date(r.registered_at).getTime()
          ) {
            const inserted = await step.query(
              `insert into affiliate_activity(event_id,referral_id,partner_id,campaign_id,kind,asset,amount,fee,builder_fee,order_id,market,buy,occurred_at)
              select id,$2,$3,$4,kind,asset,amount,fee,builder_fee,order_id,market,buy,occurred_at from affiliate_events where id=$1
              on conflict(event_id) do nothing returning event_id`,
              [e.id, r.id, r.partner_id, r.campaign_id],
            );
            if (inserted.length)
              await step.query(
                `insert into affiliate_daily(partner_id,campaign_id,referral_id,day,kind,asset,events,amount,fee,builder_fee)
              select partner_id,campaign_id,referral_id,(occurred_at at time zone 'UTC')::date,kind,asset,1,amount,fee,builder_fee from affiliate_activity where event_id=$1
              on conflict(referral_id,day,kind,asset) do update set events=affiliate_daily.events+1,amount=affiliate_daily.amount+excluded.amount,
                fee=affiliate_daily.fee+excluded.fee,builder_fee=affiliate_daily.builder_fee+excluded.builder_fee`,
                [e.id],
              );
          }
          await step.query(
            "update affiliate_events set processed_at=now(),last_error=null where id=$1",
            [e.id],
          );
          return "processed";
        });
      } catch {
        // Savepoint rolls back all projection writes; retry status survives in the outer transaction.
        await tx.query(
          `update affiliate_events set attempts=attempts+1,last_error='projection_failed',
          next_attempt_at=now()+least(3600,power(2,attempts+1)) * interval '1 second',dead_letter=(attempts+1>=8) where id=$1`,
          [e.id],
        );
        return "failed";
      }
    });
    if (result === "empty") break;
    if (result === "processed") processed++;
    else if (result === "failed") failed++;
    else waiting++;
  }
  return { processed, failed, waiting };
}

export async function reconcile(db: Db) {
  const [row] = await db.query<{
    missing: string;
    discrepancies: string;
    aggregate_mismatches: string;
  }>(`select
    (select count(*)::text from perps_builder_earnings b where not exists(select 1 from affiliate_events e where e.source='builder_receipts' and e.source_id=b.earning_id)) as missing,
    (select count(*)::text from affiliate_activity a join affiliate_events e on e.id=a.event_id
      where (a.amount,a.fee,a.builder_fee,a.kind,a.occurred_at) is distinct from (e.amount,e.fee,e.builder_fee,e.kind,e.occurred_at)) as discrepancies,
    (select count(*)::text from (
      (select referral_id,(occurred_at at time zone 'UTC')::date as day,kind,asset,count(*)::bigint events,sum(amount) amount,sum(fee) fee,sum(builder_fee) builder_fee from affiliate_activity group by 1,2,3,4
       except select referral_id,day,kind,asset,events,amount,fee,builder_fee from affiliate_daily)
      union all
      (select referral_id,day,kind,asset,events,amount,fee,builder_fee from affiliate_daily except
       select referral_id,(occurred_at at time zone 'UTC')::date,kind,asset,count(*)::bigint,sum(amount),sum(fee),sum(builder_fee) from affiliate_activity group by 1,2,3,4)
    ) diff) as aggregate_mismatches`);
  const clean =
    row.missing === "0" &&
    row.discrepancies === "0" &&
    row.aggregate_mismatches === "0";
  await db.query(
    `insert into affiliate_source_health(source,last_success_at,last_error) values('projection',case when $1 then now() end,$2)
    on conflict(source) do update set last_success_at=excluded.last_success_at,last_error=excluded.last_error,updated_at=now()`,
    [clean, clean ? null : "reconciliation_discrepancy"],
  );
  return { clean, ...row };
}

export async function detectAnomalies(db: Db) {
  // Explainable review signals, never a fraud verdict or automatic financial reversal.
  await db.query(`insert into affiliate_reviews(partner_id,referral_id,category,evidence,dedupe_key)
    select partner_id,referral_id,'rapid_opposite_fills',jsonb_build_object('minute',minute,'fills',fills,'market',market),
      'opposite:'||referral_id||':'||market||':'||minute from (
      select partner_id,referral_id,market,date_trunc('minute',occurred_at) as minute,count(*) as fills
      from affiliate_activity where kind='fill' group by 1,2,3,4 having count(*)>=20 and bool_or(buy) and bool_or(not buy)
    ) signals on conflict(dedupe_key) do nothing`);
  await db.query(`insert into affiliate_reviews(partner_id,category,evidence,dedupe_key)
    select partner_id,'registration_spike',jsonb_build_object('hour',hour,'referrals',n),'spike:'||partner_id||':'||hour
    from (select partner_id,date_trunc('hour',registered_at) as hour,count(*) as n from affiliate_referrals group by 1,2 having count(*)>=50) s
    on conflict(dedupe_key) do nothing`);
}

/** Compare the official settled snapshot using NUMERIC, including assets absent on either side. */
export async function reconcileSettlement(db: Db) {
  const [state] = await db.query<{
    fresh: boolean;
  }>(`select (configured and last_error is null and last_rest_sync_at>now()-interval '10 minutes'
   and last_rest_sync_at<=now()+interval '1 minute' and as_of_sequence>=coalesce(latest_receipt_sequence,0)
   and settled_summary is not null and settled_summary_synced_at>now()-interval '10 minutes'
   and settled_summary_as_of_sequence is not null and settled_summary_start is not null and settled_summary_end is not null) as fresh
   from perps_builder_ingestion_state where singleton`);
  const differences = await db.query<{
    asset: string;
    receipt_volume: string;
    summary_volume: string;
  }>(`with state as (select * from perps_builder_ingestion_state where singleton and settled_summary is not null),
   official as (select d->>'fee_asset' as asset,(d->>'fill_count')::bigint as fills,(d->>'notional')::numeric as volume,(d->>'builder_fee')::numeric as fees
     from state,jsonb_array_elements(settled_summary->'data') d),
   receipts as (select b.fee_asset as asset,count(*) as fills,sum(b.notional) as volume,sum(b.builder_fee) as fees
     from perps_builder_earnings b,state s where b.occurred_at>=s.settled_summary_start and b.occurred_at<=s.settled_summary_end
      and b.sequence<=s.settled_summary_as_of_sequence group by b.fee_asset)
   select coalesce(r.asset,o.asset) as asset,coalesce(r.volume,0)::text as receipt_volume,coalesce(o.volume,0)::text as summary_volume
     from receipts r full outer join official o on o.asset=r.asset
     where coalesce(r.fills,0)<>coalesce(o.fills,0) or coalesce(r.volume,0)<>coalesce(o.volume,0) or coalesce(r.fees,0)<>coalesce(o.fees,0)`);
  const [payload] = await db.query<{
    mismatches: string;
  }>(`select count(*)::text as mismatches from perps_builder_earnings b join affiliate_events e
   on e.source='builder_receipts' and e.source_id=b.earning_id where
   (b.trader_fingerprint,b.fee_asset,b.notional,b.total_fee,b.builder_fee,b.order_id,b.instrument_id::text,b.buy,b.occurred_at)
    is distinct from (e.fingerprint,e.asset,e.amount,e.fee,e.builder_fee,e.order_id,e.market,e.buy,e.occurred_at)`);
  const ready =
    Boolean(state?.fresh) &&
    differences.length === 0 &&
    payload.mismatches === "0";
  await db.query(
    `insert into affiliate_source_health(source,last_success_at,last_error) values('builder_settlement',case when $1 then now() end,$2)
   on conflict(source) do update set last_success_at=excluded.last_success_at,last_error=excluded.last_error,updated_at=now()`,
    [
      ready,
      ready
        ? null
        : !state?.fresh
          ? "collector_or_summary_stale"
          : "settlement_discrepancy",
    ],
  );
  return { ready, differences, payloadMismatches: payload.mismatches };
}
