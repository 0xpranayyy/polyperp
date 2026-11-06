import { NextResponse } from 'next/server';
import { recordEvent } from '@/lib/server/admin/events';
import { noStore, readJson, requireSession, rewardsRoute } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { joinRewards } from '@/lib/server/rewards/service';
import { attributeKolSignup, KOL_COOKIE } from '@/lib/server/kol-attribution';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = rewardsRoute(async (req) => {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const address = await requireSession(req);
  const body = await readJson(req);
  const db = await rewardsDb();
  const result = await joinRewards(db, {
    address,
    referralCode: typeof body.referralCode === 'string' ? body.referralCode.trim().toUpperCase() : null,
    tradingAccount: typeof body.tradingAccount === 'string' ? body.tradingAccount : null,
    now: Date.now(),
  });
  // KOL attribution is first-touch and separate from member referral points.
  // The HttpOnly signed click cookie is claimed only by the authenticated wallet.
  try {
    await attributeKolSignup(db, address, req.cookies.get(KOL_COOKIE)?.value);
  } catch (e) {
    console.error('[kol attribution]', e instanceof Error ? e.message : e);
  }
  if (result.created) recordEvent('rewards_join');
  const response = NextResponse.json(result, { headers: noStore });
  if (process.env.AFFILIATES_ENABLED !== 'true' && req.cookies.has(KOL_COOKIE)) response.cookies.set(KOL_COOKIE, '', { httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 0 });
  return response;
});
