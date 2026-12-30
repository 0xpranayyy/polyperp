import type { Db } from '../rewards/db';
import { getBridgeStatus } from '../../bridge/client';
import { matchBridgeTx, type FundingOp } from '../../bridge/ops';

// Public provider observations only. No wallet secrets, signing, balance
// changes or terminal credit decisions in this worker.
export async function observeTransfers(db: Db, read = getBridgeStatus) {
  const rows = await db.query<{
    owner_user_id: string;
    operation_id: string;
    operation: FundingOp;
    client_updated_at: string;
  }>(`
    with batch as (
      select owner_user_id,operation_id from funding_operations
      where lifecycle_status in ('awaiting-funds','bridging') and operation->>'bridgeAddress' is not null
        and (bridge_checked_at is null or bridge_checked_at < now() - interval '4 minutes')
      order by bridge_checked_at nulls first, updated_at desc limit 8 for update skip locked
    )
    update funding_operations f set bridge_checked_at=now() from batch b
    where (f.owner_user_id,f.operation_id)=(b.owner_user_id,b.operation_id)
    returning f.owner_user_id,f.operation_id,f.operation,f.client_updated_at`);
  let observed = 0;
  let errors = 0;
  await Promise.all(
    rows.map(async (row) => {
      try {
        const op = row.operation;
        if (!op.bridgeAddress || !/^[a-zA-Z0-9]{25,128}$/.test(op.bridgeAddress))
          throw new Error('Invalid address');
        const page = await read(op.bridgeAddress, { limit: 100 });
        const tx = matchBridgeTx(op, page.transactions, new Set());
        if (!tx || tx.status === 'UNKNOWN') return;
        const result = await db.query(
          `update funding_operations set bridge_observation = $4::jsonb
        where owner_user_id=$1 and operation_id=$2 and client_updated_at=$3
        returning operation_id`,
          [
            row.owner_user_id,
            row.operation_id,
            row.client_updated_at,
            JSON.stringify({ status: tx.status, hash: tx.txHash, at: Date.now() }),
          ],
        );
        observed += result.length;
      } catch {
        errors++;
      }
    }),
  );
  return { checked: rows.length, observed, errors };
}
