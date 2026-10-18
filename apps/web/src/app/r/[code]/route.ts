import { NextResponse, type NextRequest } from 'next/server';
import { rateLimited } from '@/lib/server/rate-limit';
import { makeKolCookie, readKolCookie, KOL_COOKIE, resolveKolLink, incrementKolClick } from '@/lib/server/kol-attribution';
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
    if (!ip || !(await rateLimited(`kol-click:${ip}`, 1200))) {
      await incrementKolClick(db, link.id);
    }

    const destination = new URL(link.destinationPath, req.url);
    const response = NextResponse.redirect(destination, 302);
    response.headers.set('Cache-Control', 'no-store');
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
