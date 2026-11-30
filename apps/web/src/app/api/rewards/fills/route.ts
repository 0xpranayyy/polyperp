import { NextResponse } from 'next/server';
import { noStore, requireSession, rewardsRoute } from '@/lib/server/rewards/http';
import { polymarketVerifier } from '@/lib/server/rewards/polymarket-verifier';
import { builderAnalyticsReadDb, rewardsDb } from '@/lib/server/rewards/postgres';
import { ingestFills, RewardsError } from '@/lib/server/rewards/service';
import { requireBetaApi } from '@/lib/server/beta/http';
import { builderTraderFingerprint } from '@/lib/server/builder-trader-fingerprint';
import { fillKey, type ClaimedFill, type TradeVerifier } from '@/lib/server/rewards/verify';
import type { Db } from '@/lib/server/rewards/db';
import { REWARDS_CONFIG } from '@polyperp/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** Score only account-bound receipts collected from Polymarket's authenticated builder earnings API. */
export const POST = rewardsRoute(async (req) => {
  if (process.env.REWARDS_BUILDER_RECEIPT_SYNC_ENABLED !== 'true') {
    throw new RewardsError('fill_sync_disabled', 503);
  }
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const address = await requireSession(req);
  const now = Date.now();
  const hashSecret = process.env.PERPS_BUILDER_TRADER_HASH_SECRET?.trim();
  if (!hashSecret || hashSecret.length < 32) throw new RewardsError('builder_receipts_unavailable', 503);

  let receiptDb: Pick<Db, 'query'>;
  try { receiptDb = await builderAnalyticsReadDb(); }
  catch { throw new RewardsError('builder_receipts_unavailable', 503); }

  const [state] = await receiptDb.query<{
    configured: boolean; last_error: string | null; last_rest_sync_at: string | null;
    as_of_sequence: number | null; latest_receipt_sequence: number | null;
  }>('select configured,last_error,last_rest_sync_at,as_of_sequence,latest_receipt_sequence from perps_builder_ingestion_state where singleton=true');
  const syncAt = state?.last_rest_sync_at ? new Date(state.last_rest_sync_at).getTime() : Number.NaN;
  const collectorFresh = Boolean(state?.configured && !state.last_error && Number.isFinite(syncAt)
    && now >= syncAt && now - syncAt <= 10 * 60_000 && state.as_of_sequence != null
    && (state.latest_receipt_sequence == null || Number(state.as_of_sequence) >= Number(state.latest_receipt_sequence)));
  if (!collectorFresh) throw new RewardsError('builder_receipts_unavailable', 503);

  const fingerprint = builderTraderFingerprint(address, hashSecret);
  const oldest = new Date(now - REWARDS_CONFIG.maxFillAgeMs);
  const receipts = await receiptDb.query<{
    earning_id: string; trade_id: string; instrument_id: number; buy: boolean; liquidity_side: string;
    price: string; quantity: string; occurred_at: string;
  }>(
    `select earning_id,trade_id,instrument_id,buy,liquidity_side,price::text,quantity::text,occurred_at
       from perps_builder_earnings
      where trader_fingerprint=$1 and occurred_at >= $2 and builder_fee > 0
      order by occurred_at,earning_id limit 50000`, [fingerprint, oldest],
  );

  const db = await rewardsDb();
  const existing = new Set((await db.query<{ receipt_id: string }>(
    "select receipt_id from rewards_fills where address=$1 and source='builder_receipt'", [address],
  )).map((row) => row.receipt_id));
  const claims: ClaimedFill[] = [];
  for (const row of receipts) {
    const receiptId = `receipt:${row.earning_id}`;
    if (existing.has(receiptId)) continue;
    const price = Number(row.price);
    const quantity = Number(row.quantity);
    const timestamp = new Date(row.occurred_at).getTime();
    if (!row.earning_id || row.earning_id.length > 160 || !Number.isInteger(Number(row.instrument_id))
      || Number(row.instrument_id) <= 0 || !Number.isFinite(price) || price <= 0
      || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(timestamp)
      || (row.liquidity_side !== 'maker' && row.liquidity_side !== 'taker')) continue;
    claims.push({
      receiptId: row.earning_id,
      tradeId: row.trade_id,
      instrumentId: Number(row.instrument_id),
      side: row.buy ? 'buy' : 'sell',
      price,
      quantity,
      timestamp,
      isMaker: row.liquidity_side === 'maker',
    });
    if (claims.length >= REWARDS_CONFIG.maxBatch) break;
  }

  const receiptVerifier: TradeVerifier = {
    ownershipVerified: true,
    async verify(fills) { return new Map(fills.map((fill) => [fillKey(fill), { status: 'match' as const }])); },
    assetClass: (instrumentId) => polymarketVerifier.assetClass(instrumentId),
  };
  const result = await ingestFills(db, { address, fills: claims, now, verifier: receiptVerifier });
  return NextResponse.json(result, { headers: noStore });
});
