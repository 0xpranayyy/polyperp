import { NextResponse } from 'next/server';
import { SESSION_COOKIE, cookieOptions } from '@/lib/server/rewards/auth';
import { noStore, requireSession, rewardsRoute, sessionAddress } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { getProfile, leaveRewards } from '@/lib/server/rewards/service';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = rewardsRoute(async (req) => {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  const address = await sessionAddress(req);
  if (!address) return NextResponse.json({ authenticated: false }, { headers: noStore });
  const profile = await getProfile(await rewardsDb(), address, Date.now());
  return NextResponse.json({ authenticated: true, address, profile }, { headers: noStore });
});

/** Leave the program: deletes every server-side rewards row for this address. */
export const DELETE = rewardsRoute(async (req) => {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  const address = await requireSession(req);
  await leaveRewards(await rewardsDb(), address);
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
});
