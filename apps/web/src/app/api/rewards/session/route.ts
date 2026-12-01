import { NextResponse } from 'next/server';
import { NONCE_COOKIE, SESSION_COOKIE, SESSION_TTL_S, cookieOptions, issueSession, verifySignIn } from '@/lib/server/rewards/auth';
import { noStore, readJson, rewardsRoute } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError, getProfile } from '@/lib/server/rewards/service';
import { requireBetaApi } from '@/lib/server/beta/http';
import { consumeSiweNonce } from '@/lib/server/siwe-nonce';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Exchange a signed SIWE message for a 30-day rewards session cookie. */
export const POST = rewardsRoute(async (req) => {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const body = await readJson(req);
  if (typeof body.message !== 'string' || typeof body.signature !== 'string' || body.message.length > 4_000) {
    throw new RewardsError('invalid_body', 400);
  }
  const now = Date.now();
  const { address, nonce } = await verifySignIn({
    message: body.message,
    signature: body.signature,
    host: req.headers.get('host') ?? '',
    nonceToken: req.cookies.get(NONCE_COOKIE)?.value,
    now,
  });
  const db = await rewardsDb();
  if (!await consumeSiweNonce(db, 'rewards', nonce, new Date(now + 10 * 60_000))) {
    throw new RewardsError('nonce_replayed', 401);
  }
  const joined = (await getProfile(db, address, now)) !== null;
  const res = NextResponse.json({ address, joined }, { headers: noStore });
  res.cookies.set(SESSION_COOKIE, await issueSession(address), cookieOptions(SESSION_TTL_S));
  res.cookies.set(NONCE_COOKIE, '', cookieOptions(0));
  return res;
});

/** Sign out of rewards on this browser. Points are kept. */
export const DELETE = rewardsRoute(async () => {
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
});
