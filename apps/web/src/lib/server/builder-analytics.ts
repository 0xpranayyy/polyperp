import 'server-only';
import type { Db } from './rewards/db';

const DAY_MS = 24 * 60 * 60 * 1000;

export const BUILDER_ANALYTICS_PERIODS = {
  '24h': DAY_MS,
  '7d': 7 * DAY_MS,
  '30d': 30 * DAY_MS,
  '90d': 90 * DAY_MS,
  '365d': 365 * DAY_MS,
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
  const decimal = /^-?\d+(?:\.\d+)?$/;
  if (!Array.isArray(summary.data)
    || typeof summary.start_timestamp !== 'number' || !Number.isFinite(summary.start_timestamp)
    || typeof summary.end_timestamp !== 'number' || !Number.isFinite(summary.end_timestamp)
    || typeof summary.as_of_sequence !== 'number' || !Number.isSafeInteger(summary.as_of_sequence)
    || typeof summary.trader_count !== 'number' || !Number.isSafeInteger(summary.trader_count)
    || typeof summary.active_approval_count !== 'number' || !Number.isSafeInteger(summary.active_approval_count)
    || !summary.data.every((row) => row && typeof row.fee_asset === 'string' && row.fee_asset.length > 0
      && typeof row.fill_count === 'number' && Number.isSafeInteger(row.fill_count) && row.fill_count >= 0
      && typeof row.notional === 'string' && decimal.test(row.notional)
      && typeof row.builder_fee === 'string' && decimal.test(row.builder_fee))
    || new Set(summary.data.map((row) => row.fee_asset)).size !== summary.data.length) return null;
  return summary as SettledSummary;
}

export function parseBuilderAnalyticsPeriod(value: string | null): BuilderAnalyticsPeriod {
  return value && Object.hasOwn(BUILDER_ANALYTICS_PERIODS, value) ? value as BuilderAnalyticsPeriod : '7d';
}

function decimalUnits(value: string, scale: number): bigint {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new Error('Invalid decimal returned by receipt database.');
  const fraction = (match[3] ?? '').padEnd(scale, '0');
  const units = BigInt(`${match[1]}${match[2]}${fraction}`);
  return units;
}

function normalizeDecimal(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new Error('Invalid decimal returned by receipt database.');
  const whole = match[2].replace(/^0+(?=\d)/, '');
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  const isZero = whole === '0' && !fraction;
  return `${match[1] === '-' && !isZero ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** Subtract Postgres NUMERIC strings without converting financial values to JS floats. */
function subtractDecimals(left: string, right: string): string {
  const leftScale = left.split('.')[1]?.length ?? 0;
  const rightScale = right.split('.')[1]?.length ?? 0;
  const scale = Math.max(leftScale, rightScale);
  const difference = decimalUnits(left, scale) - decimalUnits(right, scale);
  const negative = difference < BigInt(0);
  const absolute = (negative ? -difference : difference).toString().padStart(scale + 1, '0');
  const whole = scale ? absolute.slice(0, -scale) : absolute;
  const fraction = scale ? absolute.slice(-scale).replace(/0+$/, '') : '';
  const zero = whole === '0' && !fraction;
  return normalizeDecimal(`${negative && !zero ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`);
}

function safeCollectorError(error: string | null | undefined): string | null {
  if (!error) return null;
  const status = /HTTP\s*(\d{3})/i.exec(error)?.[1];
  if (status === '401' || /credential|authenticat/i.test(error)) {
    return 'Polymarket rejected collector authentication. Renew the worker credentials in the approved secret manager, verify the builder account, then restart the collector. Never paste credentials into this dashboard or chat.';
  }
  if (status === '403') return 'Polymarket denied the collector account access. Check builder account access and worker credentials in the approved secret manager.';
  if (status === '429') return 'Polymarket rate-limited the collector. It must complete a fresh REST reconciliation before these totals can be treated as current.';
  if (status?.startsWith('5')) return 'Polymarket receipt service returned a server error. The collector must complete a fresh reconciliation before these totals can be treated as current.';
  return 'The receipt collector reported an error. Review restricted worker logs and confirm a fresh reconciliation before reporting totals.';
}

/** Receipt rows are retained evidence, not a count of every PerpsX or venue trade. */
export async function builderAnalytics(db: Pick<Db, 'query'>, period: BuilderAnalyticsPeriod, now = Date.now(), attributionActive = false) {
  const duration = BUILDER_ANALYTICS_PERIODS[period];
  const from = duration == null ? null : new Date(now - duration).toISOString();
  const to = new Date(now).toISOString();
  const [totals] = await db.query<{
    receipts: number; traders: number; notional: string; buy_notional: string; sell_notional: string;
    first_receipt_at: string | null; latest_receipt_at: string | null;
  }>(
    `select count(*)::int as receipts,
       count(distinct trader_fingerprint)::int as traders,
       coalesce(sum(notional), 0)::text as notional,
       coalesce(sum(notional) filter (where buy), 0)::text as buy_notional,
       coalesce(sum(notional) filter (where not buy), 0)::text as sell_notional,
       min(occurred_at) as first_receipt_at,
       max(occurred_at) as latest_receipt_at
     from perps_builder_earnings
     where ($1::timestamptz is null or occurred_at >= $1) and occurred_at < $2`,
    [from, to],
  );
  const fees = await db.query<{ fee_asset: string; builder_fees: string }>(
    `select fee_asset, sum(builder_fee)::text as builder_fees from perps_builder_earnings
     where ($1::timestamptz is null or occurred_at >= $1) and occurred_at < $2
     group by fee_asset order by fee_asset`, [from, to],
  );
  const [retention] = await db.query<{ oldest_receipt_at: string | null; newest_receipt_at: string | null; future_receipt_count: number }>(
    `select min(occurred_at) filter (where occurred_at < $1) as oldest_receipt_at,
       max(occurred_at) filter (where occurred_at < $1) as newest_receipt_at,
       count(*) filter (where occurred_at >= $1)::int as future_receipt_count
     from perps_builder_earnings`, [to],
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
  const restSyncAgeMs = now - restSyncMs;
  const asOfSequence = state?.as_of_sequence == null ? null : Number(state.as_of_sequence);
  const latestReceiptSequence = state?.latest_receipt_sequence == null ? null : Number(state.latest_receipt_sequence);
  const sequenceCaughtUp = asOfSequence != null && (latestReceiptSequence == null || asOfSequence >= latestReceiptSequence);
  const collectorError = safeCollectorError(state?.last_error);
  const collectorFresh = Boolean(state?.configured && Number.isFinite(restSyncMs)
    && restSyncAgeMs >= 0 && restSyncAgeMs <= 10 * 60_000 && !state.last_error && sequenceCaughtUp);
  const receiptMetricsAvailable = attributionActive && collectorFresh;
  const receiptUnavailableReason = !attributionActive
    ? 'Builder attribution is not active now; recorded receipts remain visible, but current orders may not be tagged.'
    : collectorError ?? (!state?.configured ? 'The receipt collector is not authenticated. Stored receipt rows are shown, but this window may be incomplete.'
      : !sequenceCaughtUp ? 'The REST receipt index has not caught up with the newest stream sequence. Stored receipt rows are shown, but this window may be incomplete.'
        : !collectorFresh ? 'The latest REST reconciliation is stale. Stored receipt rows are shown, but this window may be incomplete.' : null);

  let reconciliation: { asset: string; receiptFills: number; summaryFills: number; receiptFees: string; summaryFees: string; difference: string }[] = [];
  let summaryRangeValid = false;
  if (settledSummary && state?.settled_summary_start && state.settled_summary_end && state.settled_summary_as_of_sequence != null) {
    const summaryStart = Date.parse(state.settled_summary_start);
    const summaryEnd = Date.parse(state.settled_summary_end);
    const summarySynced = state.settled_summary_synced_at ? Date.parse(state.settled_summary_synced_at) : Number.NaN;
    summaryRangeValid = Number.isFinite(summaryStart) && Number.isFinite(summaryEnd) && summaryStart < summaryEnd
      && summaryEnd <= now && Number.isFinite(summarySynced) && summarySynced <= now
      && summaryStart === settledSummary.start_timestamp && summaryEnd === settledSummary.end_timestamp
      && Number(state.settled_summary_as_of_sequence) === settledSummary.as_of_sequence;
    if (summaryRangeValid) {
      const receipts = await db.query<{ fee_asset: string; fills: number; fees: string }>(
        `select fee_asset, count(*)::int as fills, coalesce(sum(builder_fee), 0)::text as fees from perps_builder_earnings
         where occurred_at >= $1 and occurred_at <= $2 and occurred_at < $4 and sequence <= $3 group by fee_asset`,
        [state.settled_summary_start, state.settled_summary_end, state.settled_summary_as_of_sequence, to],
      );
      const receiptByAsset = new Map(receipts.map((r) => [r.fee_asset, r]));
      const assets = new Set([...settledSummary.data.map((r) => r.fee_asset), ...receiptByAsset.keys()]);
      reconciliation = [...assets].sort().map((asset) => {
        const receipt = receiptByAsset.get(asset);
        const official = settledSummary.data.find((r) => r.fee_asset === asset);
        const receiptFees = normalizeDecimal(receipt?.fees ?? '0');
        const summaryFees = normalizeDecimal(official?.builder_fee ?? '0');
        return { asset, receiptFills: Number(receipt?.fills ?? 0), summaryFills: Number(official?.fill_count ?? 0), receiptFees, summaryFees, difference: subtractDecimals(receiptFees, summaryFees) };
      });
    }
  }

  const reconciliationStatus = !settledSummary ? 'unavailable' as const
    : !summaryRangeValid ? 'invalid_window' as const
      : reconciliation.every((row) => row.receiptFills === row.summaryFills && row.difference === '0') ? 'matched' as const : 'mismatch' as const;

  return {
    available: true as const,
    receiptMetricsAvailable,
    receiptUnavailableReason,
    period,
    range: { start: from, end: to },
    generatedAt: to,
    coverage: 'attributed_receipts_only' as const,
    earningsSummaryInvalid: state?.settled_summary != null && !settledSummary,
    retention: {
      oldestReceiptAt: retention?.oldest_receipt_at ?? null,
      newestReceiptAt: retention?.newest_receipt_at ?? null,
      futureDatedReceiptsExcluded: Number(retention?.future_receipt_count ?? 0),
      sourceLookbackDays: 90,
    },
    metrics: {
      receipts: Number(totals?.receipts ?? 0),
      traders: Number(totals?.traders ?? 0),
      notional: normalizeDecimal(totals?.notional ?? '0'),
      buyNotional: normalizeDecimal(totals?.buy_notional ?? '0'),
      sellNotional: normalizeDecimal(totals?.sell_notional ?? '0'),
      builderFeesByAsset: fees.map((r) => ({ asset: r.fee_asset, amount: normalizeDecimal(r.builder_fees) })),
      firstReceiptAt: totals?.first_receipt_at ?? null,
      latestReceiptAt: totals?.latest_receipt_at ?? null,
    },
    ingestion: {
      builderAddress: state?.builder_address ?? null,
      configured: Boolean(state?.configured),
      wsConnected: Boolean(state?.ws_connected),
      lastWsMessageAt: state?.last_ws_message_at ?? null,
      lastRestSyncAt: state?.last_rest_sync_at ?? null,
      lastDeepReconcileAt: state?.last_deep_reconcile_at ?? null,
      asOfSequence,
      latestReceiptSequence,
      sequenceCaughtUp,
      latestReceiptAt: state?.latest_receipt_at ?? null,
      lastError: collectorError,
    },
    earningsSummary: settledSummary ? {
      syncedAt: state.settled_summary_synced_at,
      start: state.settled_summary_start,
      end: state.settled_summary_end,
      asOfSequence: state.settled_summary_as_of_sequence == null ? null : Number(state.settled_summary_as_of_sequence),
      traderCount: settledSummary.trader_count,
      activeApprovalCount: settledSummary.active_approval_count,
      reconciliationStatus,
      reconciliation,
    } : null,
  };
}
