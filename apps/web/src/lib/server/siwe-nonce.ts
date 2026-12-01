import 'server-only';
import { createHash } from 'node:crypto';
import type { Db } from '@/lib/server/rewards/db';

export type SiweNoncePurpose = 'funding' | 'rewards';

/** Atomically consume a signed SIWE challenge across all serverless instances. */
export async function consumeSiweNonce(
  db: Db,
  purpose: SiweNoncePurpose,
  nonce: string,
  expiresAt: Date,
): Promise<boolean> {
  if (!/^[A-Za-z0-9]{8,128}$/.test(nonce) || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) return false;
  const nonceHash = createHash('sha256').update(`${purpose}:${nonce}`).digest('hex');
  await db.query('delete from siwe_nonce_uses where expires_at <= now()');
  const rows = await db.query<{ nonce_hash: string }>(
    'insert into siwe_nonce_uses (nonce_hash, purpose, expires_at) values ($1, $2, $3) on conflict (nonce_hash) do nothing returning nonce_hash',
    [nonceHash, purpose, expiresAt],
  );
  return rows.length === 1;
}
