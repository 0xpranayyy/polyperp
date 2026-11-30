import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from './db';
import { wrapPglite } from './pglite';
import { runMigrations } from './migrations';
import { createBackup, latestManifestKey, restoreBackup, verifyStoredBackup, type BackupStore } from './backup';
import { adjustPoints, ingestFills, joinRewards, leaveRewards } from './service';
import { verifyAgainstTape, type ClaimedFill, type PublicTrade, type TradeVerifier } from './verify';
import { putPref } from '../sync/prefs';
import { startVerification, DEFAULT_PREFS } from '../email/subscriptions';

const NOW = Date.UTC(2026, 9, 12, 12, 0, 0);
const addr = (c: string) => '0x' + c.repeat(40);

function memoryStore(): BackupStore & { objects: Map<string, string> } {
  const objects = new Map<string, string>();
  return {
    objects,
    put: async (key, body) => { objects.set(key, body); },
    get: async (key) => objects.get(key) ?? null,
    list: async (prefix) => [...objects.keys()].filter((k) => k.startsWith(prefix)),
  };
}

function verifier(tape: PublicTrade[]): TradeVerifier {
  return {
    ownershipVerified: true,
    verify: (fills: ClaimedFill[]) => verifyAgainstTape(fills, async (_id, start, end) => ({
      trades: tape.filter((t) => t.timestamp >= start && t.timestamp <= end), complete: true })),
    assetClass: async () => 'crypto',
  };
}

async function freshDb(): Promise<Db> {
  const db = wrapPglite(new PGlite());
  await runMigrations(db);
  return db;
}

/** Every row of every public table, in a stable order, as Postgres renders it. */
async function snapshot(db: Db): Promise<Record<string, string>> {
  const tables = await db.query<{ t: string }>(
    "select tablename as t from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations' order by 1");
  const out: Record<string, string> = {};
  for (const { t } of tables) {
    const [r] = await db.query<{ j: string | null }>(`select json_agg(x order by x::text)::text as j from public."${t}" x`);
    out[t] = r.j ?? '[]';
  }
  return out;
}

/** A realistic database: referrals, verified fills, quests, an adjustment, an erasure, email and sync rows. */
async function seed(db: Db) {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(addr);
  const { referralCode } = await joinRewards(db, { address: a, now: NOW });
  await joinRewards(db, { address: b, referralCode, now: NOW });
  await joinRewards(db, { address: c, referralCode, now: NOW });
  await joinRewards(db, { address: d, now: NOW });
  const tape: PublicTrade[] = [];
  const claims: ClaimedFill[] = [];
  for (let i = 0; i < 12; i++) {
    const t = { tradeId: `t${i}`, price: 100 + i * 0.37, quantity: 0.5 + i, timestamp: NOW - (i + 1) * 60_000 };
    tape.push(t);
    claims.push({ tradeId: t.tradeId, instrumentId: 1 + (i % 3), side: i % 2 ? 'sell' : 'buy', price: t.price, quantity: t.quantity, timestamp: t.timestamp, isMaker: i % 4 === 0 });
  }
  await ingestFills(db, { address: b, fills: claims.slice(0, 7), now: NOW, verifier: verifier(tape) });
  await ingestFills(db, { address: c, fills: claims.slice(7), now: NOW, verifier: verifier(tape) });
  expect(await adjustPoints(db, { address: b, points: -0.37, refId: 'test-1', reason: 'Correction', now: NOW })).toBe(true);
  expect(await adjustPoints(db, { address: b, points: -0.37, refId: 'test-1', reason: 'Correction', now: NOW })).toBe(false);
  await leaveRewards(db, d);
  await putPref(db, a, 'alerts', [{ id: 'x', price: 101.5 }], 1_760_000_000_123);
  await startVerification(db, a, 'a@example.com', DEFAULT_PREFS);
  await db.query(`insert into admin_audit (address, action, detail) values ($1, 'controls_change', '{"reason":"test","n":1.5}')`, [a]);
  // Status page tables (migration 7): an incident with updates exercises the foreign key on restore.
  await db.query(`insert into status_daily (day, component, ok, degraded, down) values ('2026-10-13', 'perps', 287, 0, 1)`);
  await db.query(`insert into status_latest (component, status, latency_ms, detail, checked_at, since) values ('perps', 'ok', 120, '88 tickers', now(), now())`);
  const [inc] = await db.query<{ id: number }>(`insert into status_incidents (title, impact, components, status, created_by) values ('Orders failing', 'major', '{perps}', 'monitoring', $1) returning id`, [a]);
  await db.query(`insert into status_incident_updates (incident_id, status, body, author) values ($1, 'investigating', 'Looking', $2), ($1, 'monitoring', 'Fixed', $2)`, [inc.id, a]);
}

describe('logical backup and restore', () => {
  let source: Db;
  let before: Record<string, string>;
  beforeAll(async () => {
    source = await freshDb();
    await seed(source);
    before = await snapshot(source);
  }, 60_000);

  it('restores every row of every table exactly, across chunks', async () => {
    const store = memoryStore();
    const { manifestKey, manifest } = await createBackup(source, store, NOW, 3);
    expect(manifest.integrity).toMatchObject({ ok: true, issues: [] });
    expect(manifest.tables.rewards_ledger.chunks.length).toBeGreaterThan(1);
    expect(manifest.tables).not.toHaveProperty('schema_migrations');
    expect(await latestManifestKey(store)).toBe(manifestKey);

    const target = wrapPglite(new PGlite());
    const result = await restoreBackup(target, store, manifestKey);
    expect(result.integrity.ok).toBe(true);
    expect(await snapshot(target)).toEqual(before);
    // Referrals were relinked.
    const [refs] = await target.query<{ n: number }>('select count(*)::int as n from rewards_accounts where referred_by is not null');
    expect(refs.n).toBe(2);
  }, 60_000);

  it('recreates backed-up builder mapping tables whose schema migration came later', async () => {
    const oldSchemaSource = await freshDb();
    await oldSchemaSource.query(`insert into kol_builder_attribution_fingerprints
      (attribution_id, creator_id, campaign_id, link_id, attributed_at, trader_fingerprint)
      values ($1, 1, 1, 1, $2, $3)`, [
      '00000000-0000-4000-8000-000000000020', new Date(NOW).toISOString(), 'a'.repeat(64),
    ]);
    const expected = await snapshot(oldSchemaSource);
    const store = memoryStore();
    const { manifestKey, manifest } = await createBackup(oldSchemaSource, store, NOW);
    // This models the production backup: the table was created by a separate
    // worker migration, so the manifest's app schema version predates it.
    manifest.schemaVersion = 19;
    await store.put(manifestKey, JSON.stringify(manifest), 'application/json');

    const target = wrapPglite(new PGlite());
    const result = await restoreBackup(target, store, manifestKey);
    expect(result.integrity.ok).toBe(true);
    expect(await snapshot(target)).toEqual(expected);
  }, 60_000);

  it('keeps the append-only rules and id sequences working after a restore', async () => {
    const store = memoryStore();
    const { manifestKey } = await createBackup(source, store, NOW);
    const target = wrapPglite(new PGlite());
    await restoreBackup(target, store, manifestKey);
    await expect(target.query('update rewards_ledger set points = 0')).rejects.toThrow(/append-only/);
    const [max] = await target.query<{ m: number }>('select max(id)::int as m from rewards_ledger');
    const [row] = await target.query<{ id: number }>(
      `insert into rewards_ledger (address, season, kind, ref_id, points) values ($1, 's', 'quest', 'new', 1) returning id::int`, [addr('a')]);
    expect(row.id).toBe(max.m + 1);
  }, 60_000);

  it('refuses a tampered chunk, a missing chunk, and a non-empty target', async () => {
    const store = memoryStore();
    const { manifestKey, manifest } = await createBackup(source, store, NOW);
    const key = manifest.tables.rewards_ledger.chunks[0].key;
    const original = store.objects.get(key)!;

    store.objects.set(key, original.replace(/"points":\s*[0-9.]+/, '"points":99999'));
    await expect(verifyStoredBackup(store, manifestKey)).rejects.toThrow(/checksum mismatch/);
    store.objects.delete(key);
    await expect(verifyStoredBackup(store, manifestKey)).rejects.toThrow(/missing chunk/);
    store.objects.set(key, original);

    await expect(restoreBackup(source, store, manifestKey)).rejects.toThrow(/not empty/);
  }, 60_000);

  it('ignores a backup whose manifest was never written', async () => {
    const store = memoryStore();
    const { manifestKey } = await createBackup(source, store, NOW);
    await store.put('daily/2099-01-01T00-00-00Z/rewards_ledger.0000.json', '[]', 'application/json');
    expect(await latestManifestKey(store)).toBe(manifestKey);
  }, 60_000);

  it('does not change the source database', async () => {
    await createBackup(source, memoryStore(), NOW);
    expect(await snapshot(source)).toEqual(before);
  }, 60_000);
});
