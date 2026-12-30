import { NextResponse, type NextRequest } from 'next/server';
import { requireBetaApi } from '@/lib/server/beta/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { assertSameOrigin, noStore } from '@/lib/server/rewards/http';
import { rateLimited } from '@/lib/server/rate-limit';
import { parseFundingOperation } from '@/lib/server/funding/operations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Account-scoped, cross-device snapshots. These are explicitly not provider verification. */
export async function GET(req: NextRequest) {
  const auth = await requireBetaApi(req, { recovery: true });
  if (!auth.ok) return auth.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ error: 'funding_history_unavailable' }, { status: 503, headers: noStore });
  if (await rateLimited(`funding-ops:${auth.userId}`, 120)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore });
  const wallet = req.nextUrl.searchParams.get('wallet')?.toLowerCase() ?? null;
  if (wallet !== null && !/^0x[0-9a-f]{40}$/.test(wallet)) return new NextResponse(null, {status:400});
  const rows = await (await rewardsDb()).query<{ operation: Record<string, unknown>; updated_at: string; client_updated_at: string; reconciliation_status: string }>(
    `select operation, updated_at, client_updated_at, reconciliation_status
       from funding_operations where owner_user_id = $1 and ($2::text is null or polymarket_wallet=$2) order by updated_at desc limit 200`, [auth.userId,wallet]);
  return NextResponse.json({ operations: rows.map((row) => ({
    operation: row.operation,
    serverUpdatedAt: new Date(row.updated_at).getTime(),
    clientUpdatedAt: Number(row.client_updated_at),
    reconciliationStatus: row.reconciliation_status,
  })) }, { headers: noStore });
}

/** Idempotently mirror operation snapshots; no endpoint here moves or credits funds. */
export async function POST(req: NextRequest) {
  try { assertSameOrigin(req); } catch { return NextResponse.json({ error: 'forbidden_origin' }, { status: 403, headers: noStore }); }
  const auth = await requireBetaApi(req, { recovery: true });
  if (!auth.ok) return auth.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ error: 'funding_history_unavailable' }, { status: 503, headers: noStore });
  if (await rateLimited(`funding-ops:${auth.userId}`, 120)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore });
  const text = await req.text();
  if (text.length > 256_000) return NextResponse.json({ error: 'body_too_large' }, { status: 413, headers: noStore });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: 'invalid_json' }, { status: 400, headers: noStore }); }
  const raw = (body as { operations?: unknown } | null)?.operations;
  if (!Array.isArray(raw) || raw.length > 100) return NextResponse.json({ error: 'invalid_operations' }, { status: 400, headers: noStore });
  const operations = raw.map(parseFundingOperation);
  if (operations.some((op) => !op)) return NextResponse.json({ error: 'invalid_operation' }, { status: 400, headers: noStore });
  const db = await rewardsDb();
  await db.tx(async (tx) => {
    for (const op of operations) {
      if (!op) continue;
      await tx.query(
        `insert into funding_operations (
           owner_user_id, operation_id, polymarket_wallet, kind, source_chain_id, destination_chain_id,
           source_asset_address, destination_asset_address, source_amount_base, requested_amount,
           provider_reference, transaction_hash, lifecycle_status, reconciliation_status, fees, failure,
           operation, client_updated_at
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::jsonb,$17::jsonb,$18)
         on conflict (owner_user_id, operation_id) do update set
           source_chain_id = excluded.source_chain_id, destination_chain_id = excluded.destination_chain_id,
           source_asset_address = excluded.source_asset_address, destination_asset_address = excluded.destination_asset_address,
           source_amount_base = excluded.source_amount_base, requested_amount = excluded.requested_amount,
           provider_reference = excluded.provider_reference, transaction_hash = excluded.transaction_hash,
           lifecycle_status = excluded.lifecycle_status, reconciliation_status = excluded.reconciliation_status,
           fees = excluded.fees, failure = excluded.failure, operation = excluded.operation,
           client_updated_at = excluded.client_updated_at, updated_at = now()
         where funding_operations.polymarket_wallet = excluded.polymarket_wallet
           and funding_operations.kind = excluded.kind and excluded.client_updated_at >= funding_operations.client_updated_at`,
        [auth.userId, op.id, op.wallet, op.kind, op.sourceChain, op.destinationChain, op.sourceAsset,
          op.destinationAsset, op.sourceAmountBase, op.requestedAmount, op.providerReference, op.transactionHash,
          op.stage, op.reconciliationStatus, JSON.stringify(op.fees), op.failure ? JSON.stringify(op.failure) : null,
          JSON.stringify(op.operation), op.clientUpdatedAt]);
    }
  });
  return NextResponse.json({ saved: operations.length, verification: 'browser_reported' }, { headers: noStore });
}
