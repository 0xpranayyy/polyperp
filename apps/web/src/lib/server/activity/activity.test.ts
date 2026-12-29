import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import { parseActivity, recordActivity, recordAppActivity } from './ingest';
import { activityOverview, bucketStarts, retentionCohorts } from './metrics';
import { pruneActivity } from './retention';

const NOW = Date.UTC(2026, 9, 12, 12, 30);
const H = 3_600_000;
const D = 24 * H;
const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);
const C = '0x' + 'c'.repeat(40);
const WALLET_D = '0x' + 'd'.repeat(40);

let db: Db;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
beforeEach(async () => { await resetTestDb(db); });

describe('parseActivity', () => {
  it('accepts a well-formed event and normalises it', () => {
    expect(parseActivity({ type: 'order_filled', ref: 'fill:1:buy', market: 'btc-usd', side: 'buy', notionalUsd: 123.456, at: NOW - H }, NOW))
      .toEqual({ type: 'order_filled', ref: 'fill:1:buy', market: 'BTC-USD', side: 'buy', notionalUsd: 123.46, at: NOW - H });
  });

  it('drops anything unexpected', () => {
    for (const bad of [null, 'x', { type: 'hack' }, { type: 'order_placed', ref: 'a b' }, { type: 'order_placed', market: '<script>' },
      { type: 'order_placed', side: 'up' }, { type: 'order_placed', notionalUsd: -1 }, { type: 'order_placed', notionalUsd: 1e12 },
      { type: 'order_placed', notionalUsd: Number.NaN }, { type: 'order_placed', reason: 5 }]) {
      expect(parseActivity(bad, NOW)).toBeNull();
    }
  });

  it('records a future or stale time as now, and slugs reasons', () => {
    expect(parseActivity({ type: 'order_failed', at: NOW + H, reason: 'Rate Limit!' }, NOW)).toEqual({ type: 'order_failed', at: NOW, reason: 'rate_limit_' });
    expect(parseActivity({ type: 'order_failed', at: NOW - 2 * D }, NOW)?.at).toBe(NOW);
  });

  it('accepts stable UUID event IDs and rejects malformed IDs', () => {
    const id = '123e4567-e89b-42d3-a456-426614174000';
    expect(parseActivity({ type: 'session_opened', eventId: id }, NOW)).toMatchObject({ type: 'session_opened', eventId: id });
    expect(parseActivity({ type: 'session_opened', eventId: 'not-a-uuid' }, NOW)).toBeNull();
  });
});

describe('recordActivity', () => {
  it('stores events once per ref and per wallet', async () => {
    const e = { type: 'order_filled' as const, ref: 'fill:9:buy', notionalUsd: 10, at: NOW };
    expect(await recordActivity(db, A, true, [e, e], NOW)).toBe(1);
    expect(await recordActivity(db, A, true, [e], NOW)).toBe(0);
    // Another wallet claiming the same ref does not collide with A's.
    expect(await recordActivity(db, B, false, [e], NOW)).toBe(1);
    const rows = await db.query<{ address: string; verified: boolean }>('select address, verified from activity_events order by address');
    expect(rows).toEqual([{ address: A, verified: true }, { address: B, verified: false }]);
  });

  it('never marks anonymous events as verified, and rejects a malformed address', async () => {
    await recordActivity(db, null, true, [{ type: 'order_failed', at: NOW }], NOW);
    const [r] = await db.query<{ verified: boolean }>('select verified from activity_events');
    expect(r.verified).toBe(false);
    await expect(recordActivity(db, 'nope', true, [{ type: 'order_failed' }], NOW)).rejects.toThrow();
  });

  it('stores browser provenance separately from a wallet identity match and deduplicates event IDs', async () => {
    const e = { type: 'invite_redeemed' as const, eventId: '123e4567-e89b-42d3-a456-426614174000', at: NOW };
    expect(await recordActivity(db, A, true, [e], NOW)).toBe(1);
    expect(await recordActivity(db, A, true, [e], NOW)).toBe(0);
    const [row] = await db.query<{ source: string; identity_kind: string; event_id: string; received_at: Date }>(
      'select source, identity_kind, event_id, received_at from activity_events');
    expect(row).toMatchObject({ source: 'browser_reported', identity_kind: 'wallet_matched', event_id: e.eventId });
    expect(row.received_at).toBeInstanceOf(Date);
  });
});

describe('activityOverview', () => {
  it('reports session telemetry with browser and server provenance kept separate', async () => {
    await recordActivity(db, A, true, [
      { type: 'session_opened', ref: 'session-open', at: NOW - H },
      { type: 'session_failed', ref: 'session-fail', reason: 'proxy_rejected', at: NOW - 50 * 60_000 },
    ], NOW);
    await recordAppActivity(db, { type: 'session_renewed', ref: 'session-renew', at: NOW - 40 * 60_000 }, A, NOW);

    const overview = await activityOverview(db, '24h', NOW);
    expect(overview.sessionHealth).toMatchObject({
      opened: 1,
      renewed: 1,
      failed: 1,
      browserReported: 2,
      serverRecorded: 1,
      latestFailureAt: new Date(NOW - 50 * 60_000).toISOString(),
      failureReasons: [{ reason: 'proxy_rejected', count: 1 }],
    });
  });

  it('computes KPIs for the period and the one before, the funnel, failures, markets and series', async () => {
    // Previous 24h: B traded once.
    await recordActivity(db, B, true, [{ type: 'order_filled', ref: 'f0', market: 'ETH-USD', notionalUsd: 50, at: NOW - 30 * H }], NOW);
    // This 24h.
    await recordActivity(db, A, true, [
      { type: 'wallet_connected', ref: 'wc', at: NOW - 5 * H },
      { type: 'order_placed', ref: 'p1', market: 'BTC-USD', side: 'long', notionalUsd: 100, at: NOW - 5 * H },
      { type: 'order_filled', ref: 'f1', market: 'BTC-USD', side: 'buy', notionalUsd: 100, at: NOW - 5 * H },
      { type: 'order_failed', ref: 'x1', reason: 'rate_limit', at: NOW - 4 * H },
      { type: 'deposit', ref: 'd1', notionalUsd: 25, at: NOW - 3 * H },
    ], NOW);
    await recordActivity(db, C, false, [
      { type: 'wallet_connected', ref: 'wc', at: NOW - 2 * H },
      { type: 'order_failed', ref: 'x2', reason: 'rate_limit', at: NOW - 2 * H },
      { type: 'order_failed', ref: 'x3', reason: 'validation', at: NOW - H },
    ], NOW);
    await db.query(`insert into page_views (hour, count) values ($1, 7), ($2, 3)`, [new Date(NOW - 5 * H - 30 * 60_000), new Date(NOW - 26 * H - 30 * 60_000)]);

    const o = await activityOverview(db, '24h', NOW);
    expect(o.current).toMatchObject({ pageViews: 7, walletsConnected: 2, activeTraders: 1, firstObservedTraders: 1, ordersPlaced: 1, ordersFailed: 3, fills: 1, volume: 100, deposits: 1, depositUsd: 25 });
    expect(o.previous).toMatchObject({ pageViews: 3, activeTraders: 1, fills: 1, volume: 50, firstObservedTraders: 1 });
    expect(o.funnel.map((f) => f.value)).toEqual([7, 2, 1, 1]);
    expect(o.failures).toEqual([{ reason: 'rate_limit', count: 2 }, { reason: 'validation', count: 1 }]);
    expect(o.markets).toEqual([{ market: 'BTC-USD', volume: 100, fills: 1, traders: 1 }]);
    expect(o.series).toHaveLength(24);
    expect(o.series.reduce((s, p) => s + p.volume, 0)).toBe(100);
    expect(o.series.reduce((s, p) => s + p.pageViews, 0)).toBe(7);
    expect(o.recent[0]).toMatchObject({ type: 'order_failed', address: C, reason: 'validation' });
    expect(o.verifiedShare).toBeCloseTo(5 / 8);
  });

  it('uses complete UTC buckets aligned with the period window', () => {
    const s = bucketStarts('7d', NOW);
    expect(s).toHaveLength(7);
    expect(s.at(-1)!.toISOString()).toBe('2026-10-11T00:00:00.000Z');
    expect(s[0].toISOString()).toBe('2026-10-05T00:00:00.000Z');
  });

  it('bounds chart sums to the KPI window and counts only actual order placements in the funnel', async () => {
    await recordActivity(db, A, true, [
      { type: 'order_placed', ref: 'period-place', at: NOW - 2 * H },
      { type: 'order_filled', ref: 'period-fill', at: NOW - 2 * H, notionalUsd: 25 },
      { type: 'order_filled', ref: 'late-fill', at: NOW - 10 * 60_000, notionalUsd: 900 },
    ], NOW);
    const o = await activityOverview(db, '24h', NOW);
    expect(o.since).toBe('2026-10-11T12:00:00.000Z');
    expect(o.windowEnd).toBe('2026-10-12T12:00:00.000Z');
    expect(o.generatedAt).toBe(new Date(NOW).toISOString());
    expect(o.current.volume).toBe(25);
    expect(o.series.reduce((sum, point) => sum + point.volume, 0)).toBe(o.current.volume);
    expect(o.funnel.find((step) => step.step === 'Placed an order')?.value).toBe(1);
    expect(o.funnel.find((step) => step.step === 'Got a fill')?.value).toBe(1);
  });
});

describe('retentionCohorts', () => {
  it('groups wallets by first week and measures return in later weeks', async () => {
    const W = 7 * D;
    // Monday 2026-09-21 cohort: A and B. A returns 1 and 2 weeks later; B never.
    const mon = Date.UTC(2026, 8, 21, 10);
    await recordActivity(db, A, true, [{ type: 'order_placed', ref: 'a0', at: mon }], mon);
    await recordActivity(db, B, true, [{ type: 'order_placed', ref: 'b0', at: mon }], mon);
    await recordActivity(db, A, true, [{ type: 'order_placed', ref: 'a1', at: mon + W }], mon + W);
    await recordActivity(db, A, true, [{ type: 'order_placed', ref: 'a2', at: mon + 2 * W }], mon + 2 * W);
    // A recently active wallet whose first event predates the cohort window must
    // not be misclassified as a new wallet just because retention is bounded.
    await recordActivity(db, WALLET_D, true, [{ type: 'order_placed', ref: 'd0', at: NOW - 12 * W }], NOW - 12 * W);
    await recordActivity(db, WALLET_D, true, [{ type: 'order_placed', ref: 'd1', at: NOW - H }], NOW - H);
    const rows = await retentionCohorts(db, NOW);
    const cohort = rows.find((r) => r.week === '2026-09-21')!;
    expect(cohort.size).toBe(2);
    // Weeks 1-3 have happened (NOW is in the week of 2026-10-12); week 4 has not.
    expect(cohort.weeks).toEqual([0.5, 0.5, 0, null]);
    expect(rows.some((r) => r.week === '2026-10-12')).toBe(false);
  });
});

describe('activity retention', () => {
  it('rolls up expired activity anonymously and removes raw wallet-linked rows', async () => {
    const old = Date.UTC(2025, 0, 2, 10);
    await recordActivity(db, A, true, [
      { type: 'order_filled', ref: 'old-fill-a', market: 'BTC-USD', side: 'buy', notionalUsd: 12.34, at: old },
      { type: 'order_filled', ref: 'old-fill-b', market: 'BTC-USD', side: 'buy', notionalUsd: 0.01, at: old + H },
      { type: 'order_placed', ref: 'recent-order', at: NOW },
    ], NOW);
    const result = await pruneActivity(db);
    expect(result.deleted).toBe(2);
    const raw = await db.query<{ type: string; address: string | null }>('select type, address from activity_events');
    expect(raw).toEqual([{ type: 'order_placed', address: A }]);
    const [aggregate] = await db.query<{ event_count: number; notional_usd: string; market: string; day: string }>(
      `select event_count, notional_usd::text, market, day::text from activity_aggregate_daily`);
    expect(aggregate).toMatchObject({ event_count: 2, notional_usd: '12.35', market: 'BTC-USD', day: '2025-01-02' });
    expect(await db.query("select 1 from information_schema.columns where table_name = 'activity_aggregate_daily' and column_name = 'address'")).toHaveLength(0);
  });
});
