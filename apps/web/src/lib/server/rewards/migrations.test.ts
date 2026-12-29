import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from './db';
import { wrapPglite } from './pglite';
import { MIGRATIONS, runMigrations } from './migrations';
import { eraseRewardsAccount } from './erasure';
import { checkRewardsIntegrity } from './integrity';
import { leaveRewards } from './service';

const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);
const LATEST = Math.max(...MIGRATIONS.map((m) => m.version));

async function seedAccount(db: Db, address: string, code: string) {
  await db.query('insert into rewards_accounts (address, referral_code) values ($1, $2)', [address, code]);
}

/** One volume fill and its ledger row, with the cached totals kept in step. */
async function seedFill(db: Db, address: string, tradeId: string, points: number) {
  await db.query(
    `insert into rewards_fills (trade_id, side, address, instrument_id, price, quantity, notional_usd, is_maker, ts, day, points)
     values ($1, 'buy', $2, 6, 100, 1, 100, false, now(), '2026-10-12', $3)`, [tradeId, address, points]);
  await db.query(
    `insert into rewards_ledger (address, season, kind, ref_id, points, label) values ($1, 's1', 'volume', $2, $3, 'Trading volume')`,
    [address, `vol:${tradeId}:buy`, points]);
  await db.query(
    `update rewards_accounts set lifetime_points = (select sum(points) from rewards_ledger where address = $1) where address = $1`, [address]);
  await db.query(
    `insert into rewards_season_totals (season, address, points) select 's1', $1, sum(points) from rewards_ledger where address = $1 and season = 's1'
     on conflict (season, address) do update set points = excluded.points`, [address]);
}

describe('schema migrations', () => {
  it('apply in order once, then do nothing', async () => {
    const db = wrapPglite(new PGlite());
    const first = await runMigrations(db);
    expect(first.applied.map((m) => m.version)).toEqual(MIGRATIONS.map((m) => m.version));
    expect(first.current).toBe(LATEST);
    const again = await runMigrations(db);
    expect(again).toEqual({ applied: [], current: LATEST });
  }, 60_000);

  it('stores only account-scoped PerpsX proxy addresses for cross-device recovery', async () => {
    const db = wrapPglite(new PGlite());
    await runMigrations(db);
    const userId = '00000000-0000-4000-8000-000000000001';
    await db.query('insert into beta_users (id, privy_subject) values ($1, $2)', [userId, 'did:privy:session-test']);
    await db.query(
      `insert into perpsx_trading_sessions (user_id, account_wallet, proxy, label, expires_at)
       values ($1, $2, $3, 'polyperp-web', now() + interval '7 days')`,
      [userId, A, B],
    );
    const [saved] = await db.query<{ account_wallet: string; proxy: string; label: string }>(
      'select account_wallet, proxy, label from perpsx_trading_sessions where user_id = $1', [userId]);
    expect(saved).toEqual({ account_wallet: A, proxy: B, label: 'polyperp-web' });
    await expect(db.query(
      `insert into perpsx_trading_sessions (user_id, account_wallet, proxy, label, expires_at)
       values ($1, $2, $3, 'other-app', now() + interval '7 days')`, [userId, A, '0x' + 'c'.repeat(40)],
    )).rejects.toThrow();
  }, 60_000);

  it('convert existing floating-point points to exact decimals', async () => {
    const db = wrapPglite(new PGlite());
    await runMigrations(db, MIGRATIONS.filter((m) => m.version === 1));
    await seedAccount(db, A, 'AAAAAAA');
    // 0.1 + 0.2 in binary floating point is 0.30000000000000004.
    await db.query(`insert into rewards_ledger (address, season, kind, ref_id, points) values ($1, 's1', 'quest', 'q1', 0.1), ($1, 's1', 'quest', 'q2', 0.2)`, [A]);
    await db.query('update rewards_accounts set lifetime_points = (select sum(points) from rewards_ledger) where address = $1', [A]);
    const [before] = await db.query<{ p: number }>('select lifetime_points as p from rewards_accounts');
    expect(before.p).not.toBe(0.3);

    expect((await runMigrations(db)).applied.map((m) => m.version)).toEqual(MIGRATIONS.filter((m) => m.version > 1).map((m) => m.version));
    const [after] = await db.query<{ p: number; t: string }>(
      `select lifetime_points as p, pg_typeof(lifetime_points)::text as t from rewards_accounts`);
    expect(after).toEqual({ p: 0.3, t: 'numeric' });
    const [sum] = await db.query<{ s: number }>('select sum(points) as s from rewards_ledger');
    expect(sum.s).toBe(0.3);
  }, 60_000);

  it('roll back a failing migration completely', async () => {
    const db = wrapPglite(new PGlite());
    await runMigrations(db, MIGRATIONS.filter((m) => m.version === 1));
    const broken = [...MIGRATIONS.filter((m) => m.version === 1), { version: 2, name: 'broken', sql: 'create table half_done (id int); select * from does_not_exist;' }];
    await expect(runMigrations(db, broken)).rejects.toThrow();
    const tables = await db.query("select 1 from pg_tables where tablename = 'half_done'");
    expect(tables).toHaveLength(0);
    const [v] = await db.query<{ v: number }>('select max(version)::int as v from schema_migrations');
    expect(v.v).toBe(1);
  }, 60_000);

  it('applies the stable KOL attribution key when legacy production already used version 16', async () => {
    const db = wrapPglite(new PGlite());
    await runMigrations(db, MIGRATIONS.filter((m) => m.version < 16));
    await db.query(
      "insert into schema_migrations (version, name) values (16, 'KOL builder receipt attribution fingerprints')",
    );

    const stableAttributionMigration = MIGRATIONS.find((m) => m.name === 'stable KOL attribution identifiers');
    expect(stableAttributionMigration?.version).toBe(17);
    expect(await runMigrations(db, stableAttributionMigration ? [stableAttributionMigration] : [])).toMatchObject({
      applied: [{ version: 17, name: 'stable KOL attribution identifiers' }],
      current: 17,
    });
    const columns = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'kol_attributions' and column_name = 'attribution_id'",
    );
    expect(columns).toHaveLength(1);
  }, 60_000);
});

describe('append-only rewards history', () => {
  let db: Db;
  beforeAll(async () => { db = await createTestDb(); }, 60_000);
  beforeEach(async () => {
    await resetTestDb(db);
    await seedAccount(db, A, 'AAAAAAA');
    await seedFill(db, A, 't1', 12.5);
  });

  it('refuses to change or remove ledger and fill rows', async () => {
    await expect(db.query('update rewards_ledger set points = 999')).rejects.toThrow(/append-only/);
    await expect(db.query('delete from rewards_ledger')).rejects.toThrow(/account erasure/);
    await expect(db.query('update rewards_fills set points = 999')).rejects.toThrow(/append-only/);
    await expect(db.query('delete from rewards_fills')).rejects.toThrow(/account erasure/);
    await expect(db.exec('truncate rewards_ledger cascade')).rejects.toThrow();
    await expect(db.query('delete from rewards_accounts')).rejects.toThrow(/account erasure/);
    const [n] = await db.query<{ n: number }>('select count(*)::int as n from rewards_ledger');
    expect(n.n).toBe(1);
  });

  it('accepts corrections as adjustment rows', async () => {
    await db.query(`insert into rewards_ledger (address, season, kind, ref_id, points, label) values ($1, 's1', 'adjustment', 'adj:1', -2.5, 'Correction')`, [A]);
    const [sum] = await db.query<{ s: number }>('select sum(points) as s from rewards_ledger where address = $1', [A]);
    expect(sum.s).toBe(10);
  });

  it('erases an account only through the erasure path, leaving an anonymous tombstone', async () => {
    await seedAccount(db, B, 'BBBBBBB');
    expect(await eraseRewardsAccount(db, A, 'deleted_account_data')).toBe(true);
    expect(await eraseRewardsAccount(db, A, 'deleted_account_data')).toBe(false);
    const [left] = await db.query<{ n: number }>('select count(*)::int as n from rewards_ledger');
    expect(left.n).toBe(0);
    const tombstones = await db.query<Record<string, unknown>>('select * from rewards_erasures');
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0]).toMatchObject({ reason: 'deleted_account_data', lifetime_points: 12.5, ledger_rows: 1, fill_rows: 1 });
    expect(JSON.stringify(tombstones)).not.toContain(A.slice(2, 12));
    // The erasure switch does not leak to later statements.
    await expect(db.query('delete from rewards_accounts where address = $1', [B])).rejects.toThrow(/account erasure/);
    await expect(db.query('delete from rewards_erasures')).rejects.toThrow(/append-only/);
  });

  it('routes leaving Rewards through the erasure path', async () => {
    await leaveRewards(db, A);
    const [t] = await db.query<{ reason: string }>('select reason from rewards_erasures');
    expect(t.reason).toBe('left_rewards');
  });
});

describe('integrity check', () => {
  let db: Db;
  beforeAll(async () => { db = await createTestDb(); }, 60_000);
  beforeEach(async () => { await resetTestDb(db); });

  it('passes on consistent data and reports the totals', async () => {
    await seedAccount(db, A, 'AAAAAAA');
    await seedFill(db, A, 't1', 12.5);
    await seedFill(db, A, 't2', 0.1);
    const report = await checkRewardsIntegrity(db);
    expect(report).toMatchObject({ ok: true, accounts: 1, ledgerRows: 2, ledgerPoints: 12.6, schemaVersion: LATEST, latestVersion: LATEST, issues: [] });
  });

  it('flags cached totals that drift from the ledger', async () => {
    await seedAccount(db, A, 'AAAAAAA');
    await seedFill(db, A, 't1', 12.5);
    await db.query('update rewards_accounts set lifetime_points = 13 where address = $1', [A]);
    await db.query('update rewards_season_totals set points = 1 where address = $1', [A]);
    const report = await checkRewardsIntegrity(db);
    expect(report.ok).toBe(false);
    expect(report.issues.map((i) => i.check)).toEqual(['lifetime total differs from the ledger', 'season total differs from the ledger']);
    expect(report.issues[0].sample[0]).toMatchObject({ address: A, stored: 13, ledger: 12.5 });
  });

  it('flags a fill whose points never reached the ledger', async () => {
    await seedAccount(db, A, 'AAAAAAA');
    await db.query(
      `insert into rewards_fills (trade_id, side, address, instrument_id, price, quantity, notional_usd, is_maker, ts, day, points)
       values ('lost', 'buy', $1, 6, 100, 1, 100, false, now(), '2026-10-12', 5)`, [A]);
    const report = await checkRewardsIntegrity(db);
    expect(report.issues.map((i) => i.check)).toEqual(['fill earned points with no matching ledger row']);
  });
});
