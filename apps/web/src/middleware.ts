import { NextResponse, type NextRequest } from 'next/server';
import { geoAccess, isFundingPath, isRestrictedPath } from '@/lib/geo';

/**
 * Enforce Polymarket Perps geographic policy. Close-only users retain access
 * to the trade interface to reduce exposure; the order client checks the live
 * Polymarket geoblock endpoint before any new order is submitted.
 */
export function middleware(req: NextRequest) {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-perpsx-original-path', `${req.nextUrl.pathname}${req.nextUrl.search}`);
  const country = req.headers.get('x-vercel-ip-country')
    ?? (process.env.NODE_ENV !== 'production' || !process.env.VERCEL ? process.env.GEO_DEV_COUNTRY : null);
  const region = req.headers.get('x-vercel-ip-country-region');
  const access = geoAccess(country, region);
  const path = req.nextUrl.pathname;
  const denied = (access === 'blocked' && isRestrictedPath(path))
    || (access === 'close_only' && isFundingPath(path))
    || (access === 'unknown' && process.env.NODE_ENV === 'production' && isFundingPath(path));
  if (!denied) return NextResponse.next({ request: { headers: requestHeaders } });
  if (path.startsWith('/api/')) {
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
