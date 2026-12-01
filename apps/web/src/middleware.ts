import { NextResponse, type NextRequest } from 'next/server';

/**
 * Preserve the original URL for the app's access/session gate. Geographic
 * eligibility is checked at order submission against Polymarket's live
 * geoblock response in the user's browser. Vercel's edge country header can
 * differ from the user's venue-visible IP location, so it must not redirect
 * whole app pages or prevent account recovery before that check runs.
 */
export function middleware(req: NextRequest) {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-perpsx-original-path', `${req.nextUrl.pathname}${req.nextUrl.search}`);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ['/trade/:path*', '/wallet/:path*', '/portfolio/:path*', '/history/:path*', '/onboarding/:path*', '/algo/:path*', '/profile/:path*', '/orders/:path*', '/settings/:path*', '/rewards/:path*', '/affiliates/:path*', '/api/funding/:path*'],
};
