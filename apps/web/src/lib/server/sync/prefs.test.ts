import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import { deletePrefs, getPrefs, isSyncKey, putPref } from './prefs';

const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);

describe('synced preferences', () => {
  let db: Db;
  beforeAll(async () => { db = await createTestDb(); }, 60_000);

  it('stores per address and key', async () => {
    await putPref(db, A, 'indicators', ['ma20'], 1000);
    await putPref(db, B, 'indicators', ['rsi'], 1000);
    expect((await getPrefs(db, A)).indicators).toEqual({ value: ['ma20'], updatedAt: 1000 });
    expect((await getPrefs(db, B)).indicators?.value).toEqual(['rsi']);
  });

  it('keeps the newest write and ignores an older one', async () => {
    await putPref(db, A, 'alerts', [{ id: 'new' }], 2000);
    const stored = await putPref(db, A, 'alerts', [{ id: 'old' }], 1500);
    expect(stored).toEqual({ value: [{ id: 'new' }], updatedAt: 2000 });
  });

  it('deletes only that address', async () => {
    await deletePrefs(db, A);
    expect(await getPrefs(db, A)).toEqual({});
    expect((await getPrefs(db, B)).indicators).toBeDefined();
  });

  it('accepts only known keys', () => {
    expect(isSyncKey('drawings')).toBe(true);
    expect(isSyncKey('token')).toBe(false);
  });
});
