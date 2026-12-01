import { NextResponse } from 'next/server';
import { recordEvent } from '@/lib/server/admin/events';
import { NONCE_COOKIE, SESSION_COOKIE, SESSION_TTL_S, cookieOptions, issueSession, verifySignIn } from '@/lib/server/rewards/auth';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { syncRoute } from '@/lib/server/sync/http';
import { consumeSiweNonce } from '@/lib/server/siwe-nonce';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Exchange a signed SIWE message for the 30-day PerpsX session (shared with Rewards). */
export const POST = syncRoute(async (req) => {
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
  if (!await consumeSiweNonce(await rewardsDb(), 'rewards', nonce, new Date(now + 10 * 60_000))) {
    throw new RewardsError('nonce_replayed', 401);
  }
  const res = NextResponse.json({ address }, { headers: noStore });
  res.cookies.set(SESSION_COOKIE, await issueSession(address), cookieOptions(SESSION_TTL_S));
  res.cookies.set(NONCE_COOKIE, '', cookieOptions(0));
  recordEvent('sync_sign_in');
  return res;
});

export const DELETE = syncRoute(async () => {
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
});
