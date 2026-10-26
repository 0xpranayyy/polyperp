import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import { adminAddresses, betaOperatorAddresses, configChecklist, dbStats, operatorAddresses, roleOf } from './summary';
import { recordActivity } from '../activity/ingest';

describe('admin summary', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('parses the admin allow-list strictly', () => {
    vi.stubEnv('ADMIN_ADDRESSES', `0x${'A'.repeat(40)}, nope, 0x123`);
    expect([...adminAddresses()]).toEqual([`0x${'a'.repeat(40)}`]);
  });

  it('keeps beta-only operators read-only outside beta controls', () => {
    const wallet = `0x${'b'.repeat(40)}`;
    vi.stubEnv('BETA_OPERATOR_ADDRESSES', wallet);
    vi.stubEnv('ADMIN_ADDRESSES', '');
    vi.stubEnv('OPERATOR_ADDRESSES', '');
    expect(betaOperatorAddresses().has(wallet)).toBe(true);
    expect(adminAddresses().has(wallet)).toBe(true);
    expect(roleOf(wallet)).toBe('viewer');
    expect(operatorAddresses().has(wallet)).toBe(false);
  });

  it('reports configuration as booleans only', () => {
    vi.stubEnv('POLY_BUILDER_API_KEY', 'SECRET-VALUE-123');
    vi.stubEnv('POLY_BUILDER_SECRET', 's');
    vi.stubEnv('POLY_BUILDER_PASSPHRASE', 'p');
    vi.stubEnv('DATABASE_URL', 'pglite:.x');
    const list = configChecklist();
    expect(list.find((c) => c.key === 'builder')?.ok).toBe(true);
    expect(list.find((c) => c.key === 'db')?.ok).toBe(false);
    expect(JSON.stringify(list)).not.toContain('SECRET-VALUE-123');
  });

  describe('database stats', () => {
    let db: Db;
    beforeAll(async () => { db = await createTestDb(); }, 60_000);

    it('counts accounts, recent traders, volume and sync users', async () => {
      await db.query("insert into rewards_accounts (address, referral_code) values ('0xa', 'A1'), ('0xb', 'B1')");
      const trader = `0x${'a'.repeat(40)}`;
      await recordActivity(db, trader, true, [
        { type: 'order_filled', ref: 't1:buy', notionalUsd: 100 },
        { type: 'order_filled', ref: 't2:sell', notionalUsd: 200 },
      ]);
      await db.query("insert into user_prefs (address, key, value, updated_at) values ('0xc','alerts','[]',1)");
      expect(await dbStats(db)).toEqual({ rewardsAccounts: 2, newAccounts7d: 2, activeTraders7d: 1, reportedVolume7d: 300, syncWallets: 1 });
    });
  });
});
