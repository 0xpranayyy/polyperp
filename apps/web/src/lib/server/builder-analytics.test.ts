import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from './rewards/db';
import { builderAnalytics, parseBuilderAnalyticsPeriod } from './builder-analytics';

const NOW = Date.UTC(2026, 9, 23, 12);
let db: Db;

beforeAll(async () => { db = await createTestDb(); }, 60_000);
beforeEach(async () => {
  await resetTestDb(db);
  await db.query(`insert into perps_builder_ingestion_state (singleton, configured, last_rest_sync_at, as_of_sequence) values (true, true, $1, 0)`, [new Date(NOW).toISOString()]);
});

describe('builder receipt analytics', () => {
  it('defaults unknown periods safely', () => {
    expect(parseBuilderAnalyticsPeriod('24h')).toBe('24h');
    expect(parseBuilderAnalyticsPeriod('90d')).toBe('90d');
    expect(parseBuilderAnalyticsPeriod('365d')).toBe('365d');
    expect(parseBuilderAnalyticsPeriod('invalid')).toBe('7d');
    expect(parseBuilderAnalyticsPeriod(null)).toBe('7d');
  });

  it('counts unique fingerprints and receipt-side totals without including older rows', async () => {
    const at = (ms: number) => new Date(ms).toISOString();
    const insert = (earning: string, fingerprint: string, buy: boolean, notional: string, fee: string, time: number) => db.query(
      `insert into perps_builder_earnings
        (earning_id,trade_id,order_id,instrument_id,trader_fingerprint,buy,liquidity_side,notional,builder_fee,fee,total_fee,fee_rate,fee_asset,price,quantity,sequence,occurred_at)
       values ($1,$2,$3,6,$4,$5,'taker',$6,$7,'0.01','0.02','0.0002','pUSD','100','1',$8,$9) on conflict (earning_id) do nothing`,
      [earning, earning, earning, fingerprint, buy, notional, fee, time, at(time)],
    );
    await insert('e1', 'a'.repeat(64), true, '20', '0.004', NOW - 60 * 60_000);
    await insert('e1', 'a'.repeat(64), true, '20', '0.004', NOW - 60 * 60_000); // stream + REST replay
    await insert('e2', 'a'.repeat(64), false, '30', '0.006', NOW - 2 * 60 * 60_000);
    await insert('e3', 'b'.repeat(64), true, '99', '0.0198', NOW - 200 * 24 * 60 * 60_000);
    await insert('e4', 'c'.repeat(64), false, '15', '0.003', NOW - 40 * 24 * 60 * 60_000);
    await insert('future', 'd'.repeat(64), true, '700', '0.14', NOW + 60_000);

    const week = await builderAnalytics(db, '7d', NOW, true);
    expect(week.metrics).toMatchObject({ receipts: 2, traders: 1, notional: '50', buyNotional: '20', sellNotional: '30', builderFeesByAsset: [{ asset: 'pUSD', amount: '0.01' }] });
    expect(week.coverage).toBe('attributed_receipts_only');
    const ninetyDays = await builderAnalytics(db, '90d', NOW, true);
    expect(ninetyDays.metrics.receipts).toBe(3);
    expect(ninetyDays.metrics.notional).toBe('65');
    const year = await builderAnalytics(db, '365d', NOW, true);
    expect(year.metrics.receipts).toBe(4);
    const start = NOW - 90 * 24 * 60 * 60_000;
    const asOfSequence = NOW + 1;
    const summary = { start_timestamp: start, end_timestamp: NOW, as_of_sequence: asOfSequence, trader_count: 2, active_approval_count: 1,
      data: [{ fee_asset: 'pUSD', fill_count: 3, notional: '65', builder_fee: '0.013' }] };
    await db.query(
      `update perps_builder_ingestion_state set settled_summary = $1::jsonb, settled_summary_start = $2,
         settled_summary_end = $3, settled_summary_synced_at = $3, settled_summary_as_of_sequence = $4 where singleton = true`,
      [JSON.stringify(summary), at(start), at(NOW), asOfSequence],
    );
    const all = await builderAnalytics(db, 'all', NOW, true);
    expect(all.metrics).toMatchObject({ receipts: 4, traders: 3, notional: '164', builderFeesByAsset: [{ asset: 'pUSD', amount: '0.0328' }] });
    expect(all.range.end).toBe(new Date(NOW).toISOString());
    expect(all.retention.futureDatedReceiptsExcluded).toBe(1);
    expect(all.earningsSummary?.reconciliationStatus).toBe('matched');
    expect(all.earningsSummary?.reconciliation).toEqual([{ asset: 'pUSD', receiptFills: 3, summaryFills: 3, receiptFees: '0.013', summaryFees: '0.013', difference: '0' }]);

    await db.query("update perps_builder_ingestion_state set settled_summary = jsonb_set(settled_summary, '{data,0,builder_fee}', '\"0.013000000000000001\"') where singleton = true");
    const preciseMismatch = await builderAnalytics(db, 'all', NOW, true);
    expect(preciseMismatch.earningsSummary?.reconciliationStatus).toBe('mismatch');
    expect(preciseMismatch.earningsSummary?.reconciliation[0]?.difference).toBe('-0.000000000000000001');
  });

  it('does not present zero-fee unconfirmed routing as receipt totals', async () => {
    const unavailable = await builderAnalytics(db, '7d', NOW, false);
    expect(unavailable.receiptMetricsAvailable).toBe(false);
    expect(unavailable.metrics).toMatchObject({ receipts: 0, notional: '0' });
    expect(unavailable.receiptUnavailableReason).toMatch(/not active/);
  });

  it('keeps saved receipts visible during an authentication outage and never returns raw errors', async () => {
    await db.query("update perps_builder_ingestion_state set configured = false, last_error = 'HTTP 401 secret=must-not-leak' where singleton = true");
    const offline = await builderAnalytics(db, '7d', NOW, true);
    expect(offline.receiptMetricsAvailable).toBe(false);
    expect(offline.receiptUnavailableReason).toMatch(/rejected collector authentication/);
    expect(offline.ingestion.lastError).toMatch(/approved secret manager/);
    expect(offline.ingestion.lastError).not.toContain('must-not-leak');
  });

  it('does not reconcile a settled summary whose reporting window extends into the future', async () => {
    const start = NOW - 90 * 24 * 60 * 60_000;
    const end = NOW + 24 * 60 * 60_000;
    const summary = { start_timestamp: start, end_timestamp: end, as_of_sequence: 0, trader_count: 0, active_approval_count: 0, data: [] };
    await db.query(
      `update perps_builder_ingestion_state set settled_summary = $1::jsonb, settled_summary_start = $2,
         settled_summary_end = $3, settled_summary_synced_at = $4, settled_summary_as_of_sequence = 0 where singleton = true`,
      [JSON.stringify(summary), new Date(start).toISOString(), new Date(end).toISOString(), new Date(NOW).toISOString()],
    );
    const futureSummary = await builderAnalytics(db, '90d', NOW, true);
    expect(futureSummary.earningsSummary?.reconciliationStatus).toBe('invalid_window');
    expect(futureSummary.earningsSummary?.reconciliation).toEqual([]);
  });

  it('does not reconcile a summary whose indexed snapshot differs from its stored payload', async () => {
    const start = NOW - 90 * 24 * 60 * 60_000;
    const summary = { start_timestamp: start, end_timestamp: NOW, as_of_sequence: 8, trader_count: 0, active_approval_count: 0, data: [] };
    await db.query(
      `update perps_builder_ingestion_state set settled_summary = $1::jsonb, settled_summary_start = $2,
         settled_summary_end = $3, settled_summary_synced_at = $3, settled_summary_as_of_sequence = 9 where singleton = true`,
      [JSON.stringify(summary), new Date(start).toISOString(), new Date(NOW).toISOString()],
    );
    const mismatchedSummary = await builderAnalytics(db, '90d', NOW, true);
    expect(mismatchedSummary.earningsSummary?.reconciliationStatus).toBe('invalid_window');
    expect(mismatchedSummary.earningsSummary?.reconciliation).toEqual([]);
  });

  it('flags malformed stored summary payloads instead of treating them as missing or reconciling them', async () => {
    await db.query(`update perps_builder_ingestion_state set settled_summary = '"invalid"'::jsonb where singleton = true`);
    const invalidSummary = await builderAnalytics(db, '7d', NOW, true);
    expect(invalidSummary.earningsSummaryInvalid).toBe(true);
    expect(invalidSummary.earningsSummary).toBeNull();
  });

  it('marks receipt totals unavailable when collector freshness is older than ten minutes', async () => {
    await db.query('update perps_builder_ingestion_state set last_rest_sync_at = $1 where singleton = true', [new Date(NOW - 11 * 60_000).toISOString()]);
    const stale = await builderAnalytics(db, '7d', NOW, true);
    expect(stale.receiptMetricsAvailable).toBe(false);
    expect(stale.metrics).toMatchObject({ receipts: 0, notional: '0' });
    expect(stale.receiptUnavailableReason).toMatch(/stale/);
  });

  it('does not present receipt totals while REST indexing trails the latest stream sequence', async () => {
    await db.query(
      'update perps_builder_ingestion_state set as_of_sequence = 40, latest_receipt_sequence = 41 where singleton = true',
    );
    const behind = await builderAnalytics(db, '7d', NOW, true);
    expect(behind.receiptMetricsAvailable).toBe(false);
    expect(behind.metrics).toMatchObject({ receipts: 0, notional: '0' });
    expect(behind.ingestion.sequenceCaughtUp).toBe(false);
    expect(behind.receiptUnavailableReason).toMatch(/not caught up/);
  });

  it('rejects a future-dated REST sync as invalid freshness', async () => {
    await db.query('update perps_builder_ingestion_state set last_rest_sync_at = $1 where singleton = true', [new Date(NOW + 60_000).toISOString()]);
    const future = await builderAnalytics(db, '7d', NOW, true);
    expect(future.receiptMetricsAvailable).toBe(false);
    expect(future.metrics).toMatchObject({ receipts: 0, notional: '0' });
  });

  it('does not treat an uninitialized REST sequence as complete coverage', async () => {
    await db.query('update perps_builder_ingestion_state set as_of_sequence = null where singleton = true');
    const uninitialized = await builderAnalytics(db, '7d', NOW, true);
    expect(uninitialized.receiptMetricsAvailable).toBe(false);
    expect(uninitialized.metrics).toMatchObject({ receipts: 0, notional: '0' });
    expect(uninitialized.ingestion.sequenceCaughtUp).toBe(false);
  });
});
