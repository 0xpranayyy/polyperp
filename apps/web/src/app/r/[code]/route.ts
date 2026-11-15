import { NextResponse, type NextRequest } from 'next/server';
import { rateLimited } from '@/lib/server/rate-limit';
import { makeKolCookie, readKolCookie, KOL_COOKIE, KOL_INVITATION_COOKIE, resolveKolLink, incrementKolClick, safeKolDestination } from '@/lib/server/kol-attribution';
import { VISITOR_COOKIE, recordVisitor } from '@/lib/server/affiliates/visitors';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const validSlug = (value: string) => /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/i.test(value);

function inviteRedirect(req: NextRequest, status: 'invalid' | 'ineligible' | 'temporarily_unavailable', retryLink?: string) {
  const destination = new URL('/invite', req.url);
  destination.searchParams.set('source', 'kol');
  destination.searchParams.set('status', status);
  if (retryLink && validSlug(retryLink)) destination.searchParams.set('retryLink', retryLink);
  const response = NextResponse.redirect(destination, 302);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export async function GET(req: NextRequest, context: { params: Promise<{ code: string }> }) {
  const code = (await context.params).code;
  if (!validSlug(code)) return inviteRedirect(req, 'invalid');
  if (!process.env.DATABASE_URL?.trim()) return inviteRedirect(req, 'temporarily_unavailable', code);

  try {
    const db = await rewardsDb();
    const link = await resolveKolLink(db, code);
    if (!link) {
      const [existing] = await db.query<{ eligible: boolean }>(
        `select (l.active and c.status = 'active' and k.status = 'active'
                 and (c.starts_at is null or c.starts_at <= now())
                 and (c.ends_at is null or c.ends_at > now())) as eligible
           from kol_links l
           join kol_campaigns c on c.id = l.campaign_id
           join kol_creators k on k.id = c.creator_id
          where l.code = $1`,
        [code.toLowerCase()],
      );
      return inviteRedirect(req, existing ? 'ineligible' : 'invalid');
    }

    const current = readKolCookie(req.cookies.get(KOL_COOKIE)?.value);
    const nextCookie = current ? null : makeKolCookie(link.id);
    // Keep the immutable first-touch cookie for signup attribution, but let the
    // welcome page identify the valid KOL link most recently opened in this browser.
    const invitationCookie = makeKolCookie(link.id);
    const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    const ip = forwarded || req.headers.get('x-real-ip');
    let countable = !ip;
    if (ip) {
      try { countable = !(await rateLimited(`kol-click:${ip}`, 1200)); }
      catch { countable = false; }
    }
    if (countable) {
      // Click analytics are best effort; they must not break the invite path.
      try { await incrementKolClick(db, link.id); } catch { /* attribution cookie remains usable */ }
    }

    let visitor: string | undefined;
    if (process.env.AFFILIATES_ENABLED === 'true' && countable) {
      try {
        visitor = await recordVisitor(db, link.id, req.cookies.get(VISITOR_COOKIE)?.value);
        if (req.nextUrl.searchParams.get('entry') === 'code') await db.query(
          `insert into affiliate_code_daily(link_id,day,applications)
           values($1,(now() at time zone 'UTC')::date,1)
           on conflict(link_id,day) do update set applications=affiliate_code_daily.applications+1`,
          [link.id],
        );
      } catch { /* optional affiliate telemetry is non-blocking */ }
    }

    // The canonical KOL URL always opens the invite experience. Preserve a
    // supplied one-time backup code and a validated in-app destination.
    const betaCode = req.nextUrl.searchParams.get('invite');
    const destination = new URL('/invite', req.url);
    destination.searchParams.set('source', 'kol');
    destination.searchParams.set('next', safeKolDestination(link.destinationPath));
    if (betaCode && /^[A-Za-z0-9-]{12,64}$/.test(betaCode)) destination.searchParams.set('code', betaCode);

    const response = NextResponse.redirect(destination, 302);
    response.headers.set('Cache-Control', 'no-store');
    if (visitor) response.cookies.set(VISITOR_COOKIE, visitor, { httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 30 * 24 * 60 * 60 });
    if (nextCookie) response.cookies.set(KOL_COOKIE, nextCookie, {
      httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 30 * 24 * 60 * 60,
    });
    response.cookies.set(KOL_INVITATION_COOKIE, invitationCookie, {
      httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 30 * 24 * 60 * 60,
    });
    return response;
  } catch {
    // Keep a retryable state for transient DB/config failures. Do not tell the
    // user a real link is invalid just because verification is unavailable.
    return inviteRedirect(req, 'temporarily_unavailable', code);
  }
}
