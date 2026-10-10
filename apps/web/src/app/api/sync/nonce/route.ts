import { NextResponse } from 'next/server';
import { NONCE_COOKIE, cookieOptions, issueNonce } from '@/lib/server/rewards/auth';
import { noStore } from '@/lib/server/rewards/http';
import { syncRoute } from '@/lib/server/sync/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Single-use SIWE nonce for the shared PerpsX sign-in (same cookie as Rewards). */
export const GET = syncRoute(async () => {
  const { nonce, token } = await issueNonce();
  const res = NextResponse.json({ nonce }, { headers: noStore });
  res.cookies.set(NONCE_COOKIE, token, cookieOptions(10 * 60));
  return res;
});
