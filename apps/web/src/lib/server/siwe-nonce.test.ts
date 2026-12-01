import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from './rewards/db';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import { consumeSiweNonce } from './siwe-nonce';

let db: Db;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
beforeEach(async () => { await resetTestDb(db); });

describe('consumeSiweNonce', () => {
  it('accepts a valid nonce once and stores only its hash', async () => {
    const nonce = 'singleUseSiweNonce123';
    const expiry = new Date(Date.now() + 60_000);
    expect(await consumeSiweNonce(db, 'rewards', nonce, expiry)).toBe(true);
    expect(await consumeSiweNonce(db, 'rewards', nonce, expiry)).toBe(false);
    const rows = await db.query<{ nonce_hash: string; purpose: string }>('select nonce_hash, purpose from siwe_nonce_uses');
    expect(rows).toHaveLength(1);
    expect(rows[0].purpose).toBe('rewards');
    expect(rows[0].nonce_hash).not.toContain(nonce);
  });

  it('allows only one concurrent consumer across instances', async () => {
    const nonce = 'concurrentSiweNonce123';
    const results = await Promise.all(Array.from({ length: 8 }, () =>
      consumeSiweNonce(db, 'funding', nonce, new Date(Date.now() + 60_000))));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('rejects expired or malformed nonces', async () => {
    expect(await consumeSiweNonce(db, 'rewards', 'short', new Date(Date.now() + 60_000))).toBe(false);
    expect(await consumeSiweNonce(db, 'rewards', 'expiredSiweNonce123', new Date(Date.now() - 1))).toBe(false);
    expect(await db.query('select nonce_hash from siwe_nonce_uses')).toHaveLength(0);
  });
});
