import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import { joinRewards } from '../rewards/service';
import { recordActivity } from '../activity/ingest';
import { addNote, assertNotRestricted, correctPoints, isRestricted, listUsers, restrictWallet, unrestrictWallet, userProfile } from './users';

const NOW = Date.now();
const H = 3_600_000;
const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);
const C = '0x' + 'c'.repeat(40);
const OP = '0x' + 'f'.repeat(40);

let db: Db;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
beforeEach(async () => {
  await resetTestDb(db);
  await recordActivity(db, A, true, [
    { type: 'wallet_connected', ref: 'wc', at: NOW - 3 * H },
    { type: 'order_placed', ref: 'p1', market: 'BTC-USD', notionalUsd: 500, at: NOW - 2 * H },
    { type: 'order_filled', ref: 'f1', market: 'BTC-USD', notionalUsd: 500, at: NOW - 2 * H },
    { type: 'deposit', ref: 'd1', notionalUsd: 100, at: NOW - 3 * H },
  ], NOW);
  await recordActivity(db, B, false, [{ type: 'order_failed', ref: 'x', reason: 'validation', at: NOW - H }], NOW);
  await joinRewards(db, { address: C, now: NOW });
});

describe('user list', () => {
  it('lists every known wallet with its activity, newest first', async () => {
    const { rows, total } = await listUsers(db);
    expect(total).toBe(3);
    expect(rows.map((r) => r.address)).toEqual([C, B, A]);
    expect(rows.find((r) => r.address === A)).toMatchObject({ orders: 1, fills: 1, volume: 500, deposits: 100, verified: true, restricted: null });
    expect(rows.find((r) => r.address === C)).toMatchObject({ orders: 0, points: expect.any(Number) });
  });

  it('filters, sorts, searches and pages', async () => {
    expect((await listUsers(db, { filter: 'traders' })).rows.map((r) => r.address)).toEqual([A]);
    expect((await listUsers(db, { sort: 'volume' })).rows[0].address).toBe(A);
    expect((await listUsers(db, { q: 'BBBB' })).rows.map((r) => r.address)).toEqual([B]);
    // Input is reduced to hex characters and passed as a parameter: no injection.
    await listUsers(db, { q: "'; drop table activity_events; --" });
    expect((await listUsers(db)).total).toBe(3);
    const page = await listUsers(db, { limit: 1, offset: 1 });
    expect(page).toMatchObject({ total: 3, rows: [{ address: B }] });
  });
});

describe('restrictions, notes and corrections', () => {
  it('restricts and unrestricts with a reason, and records both in the audit log', async () => {
    await expect(restrictWallet(db, OP, A, 'no')).rejects.toMatchObject({ code: 'reason_required' });
    await expect(restrictWallet(db, OP, 'nope', 'Wash trading')).rejects.toMatchObject({ code: 'invalid_address' });
    await restrictWallet(db, OP, A.toUpperCase().replace('0X', '0x'), 'Wash trading with B');
    expect(await isRestricted(db, A)).toBe(true);
    await expect(assertNotRestricted(db, A)).rejects.toMatchObject({ code: 'wallet_restricted', status: 403 });
    expect((await listUsers(db, { filter: 'restricted' })).rows).toMatchObject([{ address: A, restricted: { reason: 'Wash trading with B', by: OP } }]);

    expect(await unrestrictWallet(db, OP, A, 'Reviewed, false alarm')).toBe(true);
    expect(await unrestrictWallet(db, OP, A, 'Again')).toBe(false);
    expect(await isRestricted(db, A)).toBe(false);
    const p = await userProfile(db, A);
    expect(p.audit.map((x) => x.action)).toEqual(['wallet_unrestrict', 'wallet_restrict']);
  });

  it('keeps notes and corrects points through the ledger', async () => {
    await addNote(db, OP, C, 'Support ticket #12: asked about points');
    await expect(addNote(db, OP, C, '   ')).rejects.toMatchObject({ code: 'note_required' });
    const before = (await userProfile(db, C)).rewards!.points;
    expect(await correctPoints(db, OP, C, 25.5, 'Missed fill, ticket #12', NOW)).toBe(true);
    await expect(correctPoints(db, OP, C, 0, 'Zero is not a correction')).rejects.toMatchObject({ code: 'invalid_adjustment' });
    const p = await userProfile(db, C);
    expect(p.rewards!.points).toBeCloseTo(before + 25.5);
    expect(p.rewards!.ledger[0]).toMatchObject({ kind: 'adjustment', points: 25.5, label: 'Missed fill, ticket #12' });
    expect(p.notes).toMatchObject([{ author: OP, body: 'Support ticket #12: asked about points' }]);
    expect(p.audit.map((x) => x.action)).toEqual(['points_adjust', 'wallet_note']);
    expect((await listUsers(db, { q: C })).rows[0].notes).toBe(1);
  });

  it('shows a profile with activity and a masked email', async () => {
    await db.query("insert into email_subscriptions (address, email, verified_at) values ($1, 'alice@example.com', now())", [A]);
    const p = await userProfile(db, A);
    expect(p.summary).toMatchObject({ address: A, email: 'verified' });
    expect(p.events).toHaveLength(4);
    expect(p.events.find((event) => event.type === 'order_filled')?.source).toBe('browser_reported');
    expect(p.email).toMatchObject({ masked: 'al•••@example.com', verified: true });
    expect(JSON.stringify(p)).not.toContain('alice@');
  });

  it('never lets the audit log be edited or deleted', async () => {
    await addNote(db, OP, A, 'x');
    await expect(db.query("update admin_audit set action = 'hidden'")).rejects.toThrow(/append-only/);
    await expect(db.query('delete from admin_audit')).rejects.toThrow(/append-only/);
  });
});
