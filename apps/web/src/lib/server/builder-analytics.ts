import 'server-only';
import type { Db } from './rewards/db';

export const BUILDER_ANALYTICS_PERIODS = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
  all: null,
} as const;

export type BuilderAnalyticsPeriod = keyof typeof BUILDER_ANALYTICS_PERIODS;

type SettledSummary = {
  start_timestamp: number;
  end_timestamp: number;
  as_of_sequence: number;
  trader_count: number;
  active_approval_count: number;
  data: { fee_asset: string; fill_count: number; notional: string; builder_fee: string }[];
};

function decodeSettledSummary(value: unknown): SettledSummary | null {
  let parsed = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed) as unknown; } catch { return null; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const summary = parsed as Partial<SettledSummary>;
  if (!Array.isArray(summary.data)
    || !Number.isFinite(summary.start_timestamp)
    || !Number.isFinite(summary.end_timestamp)
    || !Number.isFinite(summary.as_of_sequence)
    || !Number.isSafeInteger(summary.trader_count)
    || !Number.isSafeInteger(summary.active_approval_count)
    || !summary.data.every((row) => row && typeof row.fee_asset === 'string'
      && Number.isSafeInteger(row.fill_count) && typeof row.notional === 'string'
      && typeof row.builder_fee === 'string')) return null;
  return summary as SettledSummary;
}

export function parseBuilderAnalyticsPeriod(value: string | null): BuilderAnalyticsPeriod {
  return value && Object.hasOwn(BUILDER_ANALYTICS_PERIODS, value) ? value as BuilderAnalyticsPeriod : '7d';
}

/** Receipt-reconciled metrics. These describe attributed receipts, not all PerpsX activity. */
export async function builderAnalytics(db: Pick<Db, 'query'>, period: BuilderAnalyticsPeriod, now = Date.now(), attributionActive = false) {
  const duration = BUILDER_ANALYTICS_PERIODS[period];
  const from = duration == null ? null : new Date(now - duration).toISOString();
  const [totals] = await db.query<{
    receipts: number; traders: number; notional: number; buy_notional: number; sell_notional: number;
    latest_receipt_at: string | null;
  }>(
    `select count(*)::int as receipts,
       count(distinct trader_fingerprint)::int as traders,
       coalesce(sum(notional), 0) as notional,
       coalesce(sum(notional) filter (where buy), 0) as buy_notional,
       coalesce(sum(notional) filter (where not buy), 0) as sell_notional,
       max(occurred_at) as latest_receipt_at
     from perps_builder_earnings where ($1::timestamptz is null or occurred_at >= $1)`,
    [from],
  );
  const fees = await db.query<{ fee_asset: string; builder_fees: number }>(
    `select fee_asset, sum(builder_fee) as builder_fees from perps_builder_earnings
     where ($1::timestamptz is null or occurred_at >= $1) group by fee_asset order by fee_asset`, [from],
  );
  const [state] = await db.query<{
    builder_address: string | null; configured: boolean; ws_connected: boolean; last_error: string | null;
    last_ws_message_at: string | null; last_rest_sync_at: string | null; last_deep_reconcile_at: string | null;
    as_of_sequence: number | null; latest_receipt_sequence: number | null; latest_receipt_at: string | null;
    settled_summary: unknown;
    settled_summary_start: string | null; settled_summary_end: string | null; settled_summary_synced_at: string | null; settled_summary_as_of_sequence: number | null;
  }>('select builder_address, configured, ws_connected, last_ws_message_at, last_rest_sync_at, last_deep_reconcile_at, as_of_sequence, latest_receipt_sequence, latest_receipt_at, settled_summary, settled_summary_start, settled_summary_end, settled_summary_synced_at, settled_summary_as_of_sequence, last_error from perps_builder_ingestion_state where singleton = true');
  const settledSummary = decodeSettledSummary(state?.settled_summary);

  const restSyncMs = state?.last_rest_sync_at ? new Date(state.last_rest_sync_at).getTime() : Number.NaN;
  const asOfSequence = state?.as_of_sequence == null ? null : Number(state.as_of_sequence);
  const latestReceiptSequence = state?.latest_receipt_sequence == null ? null : Number(state.latest_receipt_sequence);
  const sequenceCaughtUp = asOfSequence != null && (latestReceiptSequence == null || asOfSequence >= latestReceiptSequence);
  const restSyncAgeMs = now - restSyncMs;
  const collectorFresh = Boolean(state?.configured && Number.isFinite(restSyncMs)
    && restSyncAgeMs >= 0 && restSyncAgeMs <= 10 * 60_000 && !state.last_error);
  const authenticationRequired = /HTTP (401|403)\b/.test(state?.last_error ?? '');
  const restCoverageComplete = collectorFresh && sequenceCaughtUp;
  const receiptMetricsAvailable = attributionActive && restCoverageComplete;
  const receiptUnavailableReason = !attributionActive
    ? 'PerpsX builder attribution is not active.'
    : authenticationRequired ? 'The collector credentials were rejected by Polymarket. An operator must renew them in the worker secret manager and restart the collector.'
      : !state?.configured ? 'The receipt collector has not authenticated or is not configured.'
      : !sequenceCaughtUp ? 'The REST receipt index has not caught up with the newest stream sequence.'
      : !collectorFresh ? 'The receipt collector is not configured or its latest reconciliation is stale.' : null;

  let reconciliation: { asset: string; receiptFills: number; summaryFills: number; receiptFees: number; summaryFees: number; difference: number }[] = [];
  if (settledSummary && state?.settled_summary_start && state.settled_summary_end && state.settled_summary_as_of_sequence != null) {
    const receipts = await db.query<{ fee_asset: string; fills: number; fees: number }>(
      `select fee_asset, count(*)::int as fills, sum(builder_fee) as fees from perps_builder_earnings
       where occurred_at >= $1 and occurred_at <= $2 and sequence <= $3 group by fee_asset`,
      [state.settled_summary_start, state.settled_summary_end, state.settled_summary_as_of_sequence],
    );
    const receiptByAsset = new Map(receipts.map((r) => [r.fee_asset, r]));
    const summary = settledSummary;
    const assets = new Set([...summary.data.map((r) => r.fee_asset), ...receiptByAsset.keys()]);
    reconciliation = [...assets].sort().map((asset) => {
      const receipt = receiptByAsset.get(asset);
      const official = summary.data.find((r) => r.fee_asset === asset);
      const receiptFees = Number(receipt?.fees ?? 0);
      const summaryFees = Number(official?.builder_fee ?? 0);
      return { asset, receiptFills: Number(receipt?.fills ?? 0), summaryFills: Number(official?.fill_count ?? 0), receiptFees, summaryFees, difference: receiptFees - summaryFees };
    });
  }

  return {
    available: true as const,
    receiptMetricsAvailable,
    receiptUnavailableReason,
    period,
    generatedAt: new Date(now).toISOString(),
    coverage: 'attributed_receipts_only' as const,
    metrics: receiptMetricsAvailable ? {
      receipts: Number(totals?.receipts ?? 0),
      traders: Number(totals?.traders ?? 0),
      notional: Number(totals?.notional ?? 0),
      buyNotional: Number(totals?.buy_notional ?? 0),
      sellNotional: Number(totals?.sell_notional ?? 0),
      builderFeesByAsset: fees.map((r) => ({ asset: r.fee_asset, amount: Number(r.builder_fees) })),
      latestReceiptAt: totals?.latest_receipt_at ?? null,
    } : null,
    ingestion: {
      builderAddress: state?.builder_address ?? null,
      configured: Boolean(state?.configured),
      wsConnected: Boolean(state?.ws_connected),
      lastWsMessageAt: state?.last_ws_message_at ?? null,
      lastRestSyncAt: state?.last_rest_sync_at ?? null,
      lastDeepReconcileAt: state?.last_deep_reconcile_at ?? null,
      asOfSequence: state?.as_of_sequence == null ? null : Number(state.as_of_sequence),
      latestReceiptSequence: state?.latest_receipt_sequence == null ? null : Number(state.latest_receipt_sequence),
      sequenceCaughtUp,
      collectorFresh,
      restCoverageComplete,
      authenticationRequired,
      latestReceiptAt: state?.latest_receipt_at ?? null,
      lastError: state?.last_error ?? null,
    },
    earningsSummary: settledSummary && state ? {
      syncedAt: state.settled_summary_synced_at,
      start: state.settled_summary_start,
      end: state.settled_summary_end,
      asOfSequence: state.settled_summary_as_of_sequence == null ? null : Number(state.settled_summary_as_of_sequence),
      traderCount: settledSummary.trader_count,
      activeApprovalCount: settledSummary.active_approval_count,
      reconciliation,
    } : null,
  };
}
