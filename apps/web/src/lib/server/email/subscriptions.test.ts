import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import {
  applyUnsubscribe, checkUnsubscribe, claimSend, confirmVerification, DEFAULT_PREFS, getSubscription, maskEmail,
  normalizeEmail, removeSubscription, startVerification, unsubscribeUrl, VERIFY_TTL_MS, verifiedSubscribers,
} from './subscriptions';

const A = '0x' + 'a'.repeat(40);

describe('email subscriptions', () => {
  let db: Db;
  beforeAll(async () => { db = await createTestDb(); }, 60_000);
  afterEach(() => { vi.unstubAllEnvs(); });

  it('normalizes and masks addresses, rejecting junk', () => {
    expect(normalizeEmail('  Pranay@Gmail.COM ')).toBe('pranay@gmail.com');
    expect(normalizeEmail('not-an-email')).toBeNull();
    expect(normalizeEmail('a@b')).toBeNull();
    expect(maskEmail('pranay@gmail.com')).toBe('pr••••@gmail.com');
  });

  it('verifies with the emailed token once, and not after expiry', async () => {
    const t0 = Date.parse('2026-10-10T00:00:00Z');
    const token = await startVerification(db, A, 'x@example.com', DEFAULT_PREFS, t0);
    expect((await getSubscription(db, A))?.verified).toBe(false);
    expect(await confirmVerification(db, 'wrong-token-wrong-token-1234', t0)).toBeNull();
    expect(await confirmVerification(db, token, t0 + 1000)).toBe(A);
    expect((await getSubscription(db, A))?.verified).toBe(true);
    expect(await confirmVerification(db, token, t0 + 2000)).toBeNull();

    const t2 = await startVerification(db, A, 'new@example.com', DEFAULT_PREFS, t0);
    expect((await getSubscription(db, A))?.verified).toBe(false);
    expect(await confirmVerification(db, t2, t0 + VERIFY_TTL_MS + 1)).toBeNull();
  });

  it('keeps verification when the same email is re-saved', async () => {
    const t = await startVerification(db, A, 'same@example.com', DEFAULT_PREFS);
    await confirmVerification(db, t);
    await startVerification(db, A, 'same@example.com', { ...DEFAULT_PREFS, product: true });
    expect(await getSubscription(db, A)).toMatchObject({ verified: true, prefs: { product: true } });
    expect((await verifiedSubscribers(db, 'product')).map((s) => s.address)).toEqual([A]);
  });

  it('claims each send once', async () => {
    expect(await claimSend(db, A, 'alert:1')).toBe(true);
    expect(await claimSend(db, A, 'alert:1')).toBe(false);
  });

  it('signs unsubscribe links and applies them', async () => {
    vi.stubEnv('REWARDS_JWT_SECRET', 'x'.repeat(40));
    const url = new URL(unsubscribeUrl('https://www.perpsxdex.xyz', A, 'product'));
    expect(checkUnsubscribe(A, 'product', url.searchParams.get('sig')!)).toBe(true);
    expect(checkUnsubscribe(A, 'all', url.searchParams.get('sig')!)).toBe(false);
    await applyUnsubscribe(db, A, 'all');
    expect((await getSubscription(db, A))?.prefs).toEqual({ priceAlerts: false, liquidation: false, product: false });
    await removeSubscription(db, A);
    expect(await getSubscription(db, A)).toBeNull();
  });
});
