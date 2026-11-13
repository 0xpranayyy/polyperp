import { NextResponse, type NextRequest } from 'next/server';
import { BETA_SESSION_COOKIE, readBetaSession } from '@/lib/server/beta/auth';
import { betaErrorResponse, betaNoStore } from '@/lib/server/beta/http';
import { BetaError, redeemBetaCode } from '@/lib/server/beta/service';
import { resolveKolLink } from '@/lib/server/kol-attribution';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { rateLimited } from '@/lib/server/rate-limit';
import { assertSameOrigin, readJson } from '@/lib/server/rewards/http';
import { RewardsError } from '@/lib/server/rewards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const userId = await readBetaSession(req.cookies.get(BETA_SESSION_COOKIE)?.value);
    if (!userId) return NextResponse.json({ error: 'authentication_required' }, { status: 401, headers: betaNoStore });
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
    if (await rateLimited(`beta-redeem-ip:${ip}`, 30, 60 * 60 * 1000)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: betaNoStore });
    if (await rateLimited(`beta-redeem:${userId}`, 8)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: betaNoStore });
    const body = await readJson(req);
    if (typeof body.code !== 'string' || body.code.length > 80) return NextResponse.json({ error: 'invite_invalid' }, { status: 400, headers: betaNoStore });
    const db = await rewardsDb();
    try {
      const result = await redeemBetaCode(db, userId, body.code);
      return NextResponse.json(result, { headers: betaNoStore });
    } catch (error) {
      // Tracking slugs are not beta admission codes. Return a useful message
      // instead of making an active KOL code look broken.
      if (error instanceof BetaError && error.code === 'invite_invalid' && await resolveKolLink(db, body.code)) {
        return NextResponse.json({ error: 'kol_tracking_code_not_beta_invite' }, { status: 400, headers: betaNoStore });
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
    return betaErrorResponse(error);
  }
}
