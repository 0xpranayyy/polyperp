import { NextResponse, after, type NextRequest } from 'next/server';
import { BETA_SESSION_COOKIE, betaCookieOptions, betaSessionTtlSeconds, issueBetaSession, verifyPrivyToken } from '@/lib/server/beta/auth';
import { betaErrorResponse, betaNoStore } from '@/lib/server/beta/http';
import { betaAccess, ensureBetaUser } from '@/lib/server/beta/service';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { rateLimited } from '@/lib/server/rate-limit';
import { RewardsError } from '@/lib/server/rewards/service';
import { assertSameOrigin } from '@/lib/server/rewards/http';
import { KOL_COOKIE, recordKolRegistration } from '@/lib/server/kol-attribution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (await rateLimited(`beta-session:${ip}`, 30)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: betaNoStore });
    const authorization = req.headers.get('authorization') ?? '';
    const token = authorization.match(/^Bearer ([^ ]+)$/)?.[1];
    if (!token) throw new RewardsError('authentication_required', 401);
    const privySubject = await verifyPrivyToken(token);
    const db = await rewardsDb();
    const userId = await ensureBetaUser(db, privySubject);
    const kolTouch = req.cookies.get(KOL_COOKIE)?.value;
    if (kolTouch) after(async () => {
      try { await recordKolRegistration(db, userId, kolTouch); }
      catch { console.error('[KOL registration]', { error: 'registration_tracking_failed' }); }
    });
    const access = await betaAccess(db, userId);
    if (process.env.AFFILIATES_ENABLED === 'true') {
      const touch = req.cookies.get('px_kol_first_touch')?.value;
      if (touch) after(async () => {
        try { const { recordRegistration } = await import('@/lib/server/affiliates/identity'); await recordRegistration(db, userId, touch); }
        catch { console.error('[affiliate registration]', { error: 'registration_tracking_failed' }); }
      });
    }
    const response = NextResponse.json({ userId, ...access }, { headers: betaNoStore });
    response.cookies.set(BETA_SESSION_COOKIE, await issueBetaSession(userId), betaCookieOptions(betaSessionTtlSeconds()));
    return response;
  } catch (error) {
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
    return betaErrorResponse(error);
  }
}

export async function DELETE(req: NextRequest) {
  try { assertSameOrigin(req); } catch (error) {
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
    return betaErrorResponse(error);
  }
  const response = NextResponse.json({ ok: true }, { headers: betaNoStore });
  response.cookies.set(BETA_SESSION_COOKIE, '', betaCookieOptions(0));
  return response;
}
