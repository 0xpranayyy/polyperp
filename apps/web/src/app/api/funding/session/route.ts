import { NextResponse, type NextRequest } from 'next/server';
import { recordEvent } from '@/lib/server/admin/events';
import { requireBetaApi } from '@/lib/server/beta/http';
import { isSameOriginRequest } from '@/lib/server/funding/origin';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { consumeSiweNonce } from '@/lib/server/siwe-nonce';
import {
  FUND_NONCE_COOKIE, FUND_SESSION_COOKIE, FUND_SESSION_TTL_S, FundingAuthError,
  fundCookieOptions, issueFundSession, readFundSession, verifyFundSignIn, walletSetupEnabled,
} from '@/lib/server/funding/auth';

export const runtime = 'nodejs';

/** Who is signed in for funding, if anyone. */
export async function GET(req: NextRequest) {
  if (!walletSetupEnabled()) return NextResponse.json({ error: 'not_available' }, { status: 404 });
  const address = await readFundSession(req.cookies.get(FUND_SESSION_COOKIE)?.value);
  return NextResponse.json({ address }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Exchange a signed SIWE message for a funding session cookie. */
export async function POST(req: NextRequest) {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  if (!walletSetupEnabled()) return NextResponse.json({ error: 'not_available' }, { status: 404 });
  if (!isSameOriginRequest(req.headers.get('origin'), req.headers.get('host'))) {
    return NextResponse.json({ error: 'forbidden_origin' }, { status: 403 });
  }
  let body: { message?: unknown; signature?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'bad_request' }, { status: 400 }); }
  if (typeof body.message !== 'string' || typeof body.signature !== 'string' || body.message.length > 2000) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  try {
    const now = Date.now();
    const { address, nonce } = await verifyFundSignIn({
      message: body.message, signature: body.signature, host: req.headers.get('host') ?? '',
      nonceToken: req.cookies.get(FUND_NONCE_COOKIE)?.value, now,
    });
    if (!await consumeSiweNonce(await rewardsDb(), 'funding', nonce, new Date(now + 10 * 60_000))) {
      throw new FundingAuthError('nonce_replayed');
    }
    const res = NextResponse.json({ address });
    res.cookies.set(FUND_SESSION_COOKIE, await issueFundSession(address), fundCookieOptions(FUND_SESSION_TTL_S));
    recordEvent('funding_sign_in');
    res.cookies.set(FUND_NONCE_COOKIE, '', fundCookieOptions(0));
    return res;
  } catch (e) {
    const code = e instanceof FundingAuthError ? e.code : 'verify_failed';
    return NextResponse.json({ error: code }, { status: 401 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!isSameOriginRequest(req.headers.get('origin'), req.headers.get('host'))) {
    return NextResponse.json({ error: 'forbidden_origin' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(FUND_SESSION_COOKIE, '', fundCookieOptions(0));
  return res;
}
