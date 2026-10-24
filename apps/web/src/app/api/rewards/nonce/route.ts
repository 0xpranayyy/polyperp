import { NextResponse } from 'next/server';
import { NONCE_COOKIE, cookieOptions, issueNonce } from '@/lib/server/rewards/auth';
import { noStore, rewardsRoute } from '@/lib/server/rewards/http';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Issue a single-use SIWE nonce, bound to this browser by an HttpOnly cookie. */
export const GET = rewardsRoute(async (req) => {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const { nonce, token } = await issueNonce();
  const res = NextResponse.json({ nonce }, { headers: noStore });
  res.cookies.set(NONCE_COOKIE, token, cookieOptions(10 * 60));
  return res;
});
