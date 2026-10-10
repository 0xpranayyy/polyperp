import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import type { Db } from './rewards/db';
import { deleteAccountData, exportAccountData } from './account-data';
import { startVerification, DEFAULT_PREFS } from './email/subscriptions';
import { putPref } from './sync/prefs';

const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);

describe('account data', () => {
  let db: Db;
  beforeAll(async () => { db = await createTestDb(); }, 60_000);

  it('exports and deletes everything stored for one wallet, leaving others intact', async () => {
    await db.query("insert into rewards_accounts (address, referral_code) values ($1, 'AAAAAAA'), ($2, 'BBBBBBB')", [A, B]);
    await db.query('update rewards_accounts set referred_by = $1 where address = $2', [A, B]);
    await db.query("insert into rewards_fills (trade_id, side, address, instrument_id, price, quantity, notional_usd, is_maker, ts, day, points) values ('t1','buy',$1,6,100,1,100,false,now(),'2026-10-10',1)", [A]);
    await putPref(db, A, 'alerts', [{ id: 'x' }], 1);
    await startVerification(db, A, 'a@example.com', DEFAULT_PREFS);

    const exp = await exportAccountData(db, A.toUpperCase().replace('0X', '0x'));
    expect(exp.rewards.account?.referral_code).toBe('AAAAAAA');
    expect(exp.rewards.fills).toHaveLength(1);
    expect(exp.email?.email).toBe('a@example.com');
    expect(exp.syncedPreferences.alerts.value).toEqual([{ id: 'x' }]);
    expect(JSON.stringify(exp)).not.toContain('verify_token_hash');

    await deleteAccountData(db, A);
    const after = await exportAccountData(db, A);
    expect(after).toMatchObject({ rewards: { account: null, fills: [] }, email: null, syncedPreferences: {} });
    const [b] = await db.query<{ referred_by: string | null }>('select referred_by from rewards_accounts where address = $1', [B]);
    expect(b.referred_by).toBeNull();
  });
});
