import { NextResponse, type NextRequest } from 'next/server';
import { rateLimited } from '@/lib/server/rate-limit';
import { makeKolCookie, readKolCookie, KOL_COOKIE, resolveKolLink, incrementKolClick } from '@/lib/server/kol-attribution';
import { VISITOR_COOKIE,recordVisitor } from '@/lib/server/affiliates/visitors';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ code: string }> }) {
  const fallback = NextResponse.redirect(new URL('/', req.url), 302);
  fallback.headers.set('Cache-Control', 'no-store');
  if (!process.env.DATABASE_URL?.trim()) return fallback;
  try {
    const code = (await context.params).code;
    const db = await rewardsDb();
    const link = await resolveKolLink(db, code);
    if (!link) return fallback;

    const current = readKolCookie(req.cookies.get(KOL_COOKIE)?.value);
    const nextCookie = current ? null : makeKolCookie(link.id);

    const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    const ip = forwarded || req.headers.get('x-real-ip');
    const countable = !ip || !(await rateLimited(`kol-click:${ip}`, 1200));
    if (countable) {
      await incrementKolClick(db, link.id);
    }

    let visitor: string | undefined;
    if (process.env.AFFILIATES_ENABLED === 'true' && countable) {
      try {
        visitor = await recordVisitor(db, link.id, req.cookies.get(VISITOR_COOKIE)?.value);
        if (req.nextUrl.searchParams.get('entry') === 'code') await db.query(`insert into affiliate_code_daily(link_id,day,applications)
          values($1,(now() at time zone 'UTC')::date,1) on conflict(link_id,day) do update set applications=affiliate_code_daily.applications+1`,[link.id]);
      }
      catch { console.error('[affiliate visitor]', { error: 'visitor_record_failed' }); }
    }
    // Batch onboarding links carry a single-use beta code through the KOL
    // redirect. Set the first-touch cookie before signup/redeem begins.
    const betaCode = req.nextUrl.searchParams.get('invite');
    const destination = betaCode && /^[A-Za-z0-9-]{12,64}$/.test(betaCode)
      ? new URL(`/invite?code=${encodeURIComponent(betaCode)}`, req.url)
      : new URL(link.destinationPath, req.url);
    const response = NextResponse.redirect(destination, 302);
    response.headers.set('Cache-Control', 'no-store');
    if (visitor) response.cookies.set(VISITOR_COOKIE, visitor, { httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 30 * 24 * 60 * 60 });
    if (nextCookie) {
      response.cookies.set(KOL_COOKIE, nextCookie, {
        httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 30 * 24 * 60 * 60,
      });
    }
    return response;
  } catch (e) {
    console.error('[kol redirect]', e instanceof Error ? e.message : e);
    return fallback;
  }
}
