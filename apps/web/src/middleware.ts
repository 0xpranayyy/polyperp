import { NextResponse, type NextRequest } from 'next/server';

/**
 * Preserve the original URL for the app's access/session gate. Geographic
 * eligibility is checked at order submission against Polymarket's live
 * geoblock response in the user's browser. Vercel's edge country header can
 * differ from the user's venue-visible IP location, so it must not redirect
 * whole app pages or prevent account recovery before that check runs.
 */
export async function middleware(req: NextRequest) {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-perpsx-original-path', `${req.nextUrl.pathname}${req.nextUrl.search}`);
  // `?ref=` has historically carried a Rewards code. Resolve it server-side
  // before interpreting it as a KOL code so both link types keep working.
  const candidate = req.nextUrl.pathname === '/' ? req.nextUrl.searchParams.get('ref')?.trim() : '';
  if (candidate && /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/i.test(candidate)) {
    const resolver = new URL('/api/kol/ref-resolver', req.url);
    resolver.searchParams.set('ref', candidate);
    try {
      const response = await fetch(resolver, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      const result = await response.json() as { kol?: boolean };
      if (response.ok && result.kol === true) {
        const target = req.nextUrl.clone();
        target.pathname = `/r/${encodeURIComponent(candidate)}`;
        target.searchParams.delete('ref');
        return NextResponse.redirect(target, 302);
      }
    } catch { /* Preserve the homepage and legacy Rewards referral on failure. */ }
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ['/', '/trade/:path*', '/wallet/:path*', '/portfolio/:path*', '/history/:path*', '/onboarding/:path*', '/algo/:path*', '/profile/:path*', '/orders/:path*', '/settings/:path*', '/rewards/:path*', '/affiliates/:path*', '/api/funding/:path*'],
};
