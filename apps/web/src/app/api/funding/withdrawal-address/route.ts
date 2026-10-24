import { NextResponse, type NextRequest } from 'next/server';
import { isAddress } from 'viem';
import { createWithdrawalAddresses } from '@/lib/bridge/client';
import { getBuilderCode } from '@/lib/server/builder';
import { FUND_SESSION_COOKIE, issueWithdrawalGrant, rateLimited, readFundSession, walletSetupEnabled } from '@/lib/server/funding/auth';
import { isSameOriginRequest } from '@/lib/server/funding/origin';
import { readOpsFlags } from '@/lib/server/ops';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { isRestricted } from '@/lib/server/admin/users';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Create the bridge address server-side and authorize only its exact pUSD transfer. */
export async function POST(req: NextRequest) {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  if (!walletSetupEnabled()) return NextResponse.json({ error: 'relayer_unavailable' }, { status: 404 });
  if (!isSameOriginRequest(req.headers.get('origin'), req.headers.get('host'))) return NextResponse.json({ error: 'forbidden_origin' }, { status: 403 });
  if ((await readOpsFlags()).walletSetupPaused) return NextResponse.json({ error: 'paused' }, { status: 503 });
  const signer = await readFundSession(req.cookies.get(FUND_SESSION_COOKIE)?.value);
  if (!signer) return NextResponse.json({ error: 'sign_in_required' }, { status: 401 });
  if (await rateLimited(signer)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  if (process.env.DATABASE_URL?.trim() && await isRestricted(await rewardsDb(), signer)) return NextResponse.json({ error: 'wallet_restricted' }, { status: 403 });

  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'bad_request' }, { status: 400 }); }
  const input = body as Record<string, unknown>;
  const wallet = String(input?.wallet ?? '');
  const toChainId = String(input?.toChainId ?? '');
  const toTokenAddress = String(input?.toTokenAddress ?? '');
  const recipient = String(input?.recipient ?? '');
  const amount = String(input?.amount ?? '');
  if (!isAddress(wallet) || !/^\d+$/.test(toChainId) || !isAddress(toTokenAddress) || !/^\d+$/.test(amount) || BigInt(amount) <= BigInt(0) || recipient.length < 20 || recipient.length > 128) {
    return NextResponse.json({ error: 'invalid_withdrawal' }, { status: 400 });
  }
  try {
    const addresses = await createWithdrawalAddresses({ polymarketWallet: wallet, toChainId, toTokenAddress, recipient }, { builderCode: getBuilderCode() });
    if (!addresses.evm || !isAddress(addresses.evm)) return NextResponse.json({ error: 'bridge_address_missing' }, { status: 502 });
    const grant = await issueWithdrawalGrant({ signer, wallet, to: addresses.evm, amount });
    return NextResponse.json({ addresses, grant }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'bridge_unavailable' }, { status: 502 });
  }
}
