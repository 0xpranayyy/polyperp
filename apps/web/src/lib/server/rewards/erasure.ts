import type { Db } from './db';
import { ERASURE_SETTING } from './migrations';

export type ErasureReason = 'left_rewards' | 'deleted_account_data';

/**
 * The only way rewards history leaves the database. Database triggers refuse
 * every other delete, update or truncate of the ledger, fills and accounts.
 *
 * Removes the account and, by cascade, its ledger, fills, season totals and
 * achievements, and records an anonymous tombstone (no address) with what was
 * removed, so a points audit can still reconcile. Referral credit already paid
 * to the person who referred this wallet stays with them.
 *
 * Returns false when there was no account.
 */
export async function eraseRewardsAccount(db: Db, address: string, reason: ErasureReason): Promise<boolean> {
  return db.tx(async (tx) => {
    const [account] = await tx.query<{ lifetime_points: number }>(
      'select lifetime_points from rewards_accounts where address = $1 for update', [address]);
    if (!account) return false;
    const [counts] = await tx.query<{ ledger: number; fills: number }>(
      `select (select count(*)::int from rewards_ledger where address = $1) as ledger,
              (select count(*)::int from rewards_fills where address = $1) as fills`, [address]);
    await tx.query(
      'insert into rewards_erasures (reason, lifetime_points, ledger_rows, fill_rows) values ($1, $2, $3, $4)',
      [reason, account.lifetime_points, counts.ledger, counts.fills]);
    await tx.query('select set_config($1, $2, true)', [ERASURE_SETTING, 'on']);
    await tx.query('delete from kol_attributions where address = $1', [address]);
    await tx.query('delete from rewards_accounts where address = $1', [address]);
    await tx.query('select set_config($1, $2, true)', [ERASURE_SETTING, 'off']);
    return true;
  });
}
