import { NextResponse, type NextRequest } from 'next/server';
import { isBlocked, isRestrictedPath, parseCountryList } from '@/lib/geo';

/**
 * Keep visitors from blocked jurisdictions out of trading and funding.
 * Vercel sets `x-vercel-ip-country`; locally GEO_DEV_COUNTRY simulates one.
 * Market pages, docs and legal pages stay readable everywhere.
 */
export function middleware(req: NextRequest) {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-perpsx-original-path', `${req.nextUrl.pathname}${req.nextUrl.search}`);
  const blocked = parseCountryList(process.env.GEO_BLOCKED_COUNTRIES);
  if (blocked.size === 0 || !isRestrictedPath(req.nextUrl.pathname)) return NextResponse.next({ request: { headers: requestHeaders } });
  const country = req.headers.get('x-vercel-ip-country')
    ?? (process.env.NODE_ENV !== 'production' || !process.env.VERCEL ? process.env.GEO_DEV_COUNTRY : null);
  if (!isBlocked(country, blocked)) return NextResponse.next({ request: { headers: requestHeaders } });
  if (req.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'unavailable_in_region' }, { status: 451 });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/restricted';
  url.search = '';
  return NextResponse.rewrite(url, { status: 451 });
}

export const config = {
  matcher: ['/trade/:path*', '/wallet/:path*', '/portfolio/:path*', '/history/:path*', '/onboarding/:path*', '/algo/:path*', '/profile/:path*', '/orders/:path*', '/settings/:path*', '/rewards/:path*', '/affiliates/:path*', '/api/funding/:path*'],
};
