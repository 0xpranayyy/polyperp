import { NextResponse, type NextRequest } from 'next/server';
import { buildHmacSignature } from '@polymarket/client';
import { getBuilderCredentials } from '@/lib/server/builder';
import { readOpsFlags } from '@/lib/server/ops';
import { recordEvent } from '@/lib/server/admin/events';
import { FUND_SESSION_COOKIE, rateLimited, readFundSession, readWithdrawalGrant, walletSetupEnabled } from '@/lib/server/funding/auth';
import { checkRelayerRequest, isRecoveryRelayerRequest } from '@/lib/server/funding/policy';
import { isSameOriginRequest } from '@/lib/server/funding/origin';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { isRestricted } from '@/lib/server/admin/users';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';

/**
 * Remote builder signing for the SDK's `remoteBuilderSigning` (funding client
 * only). Returns the four POLY_BUILDER_* headers for ONE relayer request, after
 * checking the caller is signed in and the request is one PerpsX allows for
 * that wallet (lib/server/funding/policy.ts). The secret never leaves the server.
 *
 * This is authenticated and is not a
 * general signing oracle: CLOB, Perps and any other relayer paths are refused.
 */
export async function POST(req: NextRequest) {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  if (!walletSetupEnabled()) return NextResponse.json({ error: 'not_available' }, { status: 404 });
  if (!isSameOriginRequest(req.headers.get('origin'), req.headers.get('host'))) {
    return NextResponse.json({ error: 'forbidden_origin' }, { status: 403 });
  }
  if ((await readOpsFlags()).walletSetupPaused) return NextResponse.json({ error: 'paused' }, { status: 503, headers: { 'Retry-After': '300' } });
  const signer = await readFundSession(req.cookies.get(FUND_SESSION_COOKIE)?.value);
  if (!signer) return NextResponse.json({ error: 'sign_in_required' }, { status: 401 });
  if (await rateLimited(signer)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  if (process.env.DATABASE_URL?.trim() && await isRestricted(await rewardsDb(), signer)) {
    return NextResponse.json({ error: 'wallet_restricted' }, { status: 403 });
  }

  let input: { method?: unknown; path?: unknown; body?: unknown };
  try { input = await req.json(); } catch { return NextResponse.json({ error: 'bad_request' }, { status: 400 }); }
  const grant = await readWithdrawalGrant(req.headers.get('x-perpsx-withdrawal-grant') ?? undefined, signer);
  const verdict = checkRelayerRequest(input, signer, grant);
  if (!verdict.ok) return NextResponse.json({ error: 'not_allowed', reason: verdict.reason }, { status: 403 });
  if (beta.recoveryOnly) {
    if (!isRecoveryRelayerRequest(input) || (String(input.method).toUpperCase() === 'POST' && !grant)) {
      return NextResponse.json({ error: 'recovery_action_not_allowed' }, { status: 403 });
    }
  }
  if (String(input.method).toUpperCase() === 'POST') {
    const type = (() => { try { return (typeof input.body === 'string' ? JSON.parse(input.body) : input.body)?.type; } catch { return null; } })();
    if (type === 'WALLET-CREATE') recordEvent('wallet_create_signed');
    else if (type === 'WALLET') recordEvent('gasless_tx_signed');
  }

  // The SDK's documented server-side signing pattern (buildHmacSignature).
  const creds = getBuilderCredentials();
  if (!creds) return NextResponse.json({ error: 'builder_not_configured' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const timestamp = Math.floor(Date.now() / 1000);
  const body = typeof input.body === 'string' ? input.body : input.body == null ? undefined : JSON.stringify(input.body);
  const headers = {
    POLY_BUILDER_API_KEY: creds.key,
    POLY_BUILDER_PASSPHRASE: creds.passphrase,
    POLY_BUILDER_SIGNATURE: await buildHmacSignature(creds.secret, timestamp, String(input.method).toUpperCase(), String(input.path), body),
    POLY_BUILDER_TIMESTAMP: `${timestamp}`,
  };
  return NextResponse.json(headers, { headers: { 'Cache-Control': 'no-store' } });
}
