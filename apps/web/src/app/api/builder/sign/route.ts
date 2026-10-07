import { NextResponse } from 'next/server';

/**
 * Disabled: this returned the Builder API key and passphrase to any caller.
 *
 * It took an unauthenticated POST and answered with POLY_BUILDER_API_KEY,
 * POLY_BUILDER_PASSPHRASE, a signature over whatever method and path the caller
 * asked for, and a timestamp. A single curl was enough to walk away with the
 * builder credentials and act under our builder profile. It was also a general
 * signing oracle: it signed any request it was handed.
 *
 * Returning fewer fields is not a fix. The SDK's remote-signing contract wants
 * all four POLY_BUILDER_* headers back, so a browser-side signer necessarily
 * means the key reaches the browser — and anything the browser can read, an
 * unauthenticated caller can read too, because there is no server-side session
 * to check against.
 *
 * The integration that works is a server-side proxy: the browser asks this
 * origin to place the order, the server attaches the builder headers and talks
 * to Polymarket itself, and the credentials never leave the server. Until that
 * exists, this route stays disabled.
 *
 * Nothing in the app calls it — builderAttributionAuth() has no callers — so
 * disabling it costs no functionality today.
 *
 * Same failure as /api/relayer/authorize, disabled for the same reason in
 * commit 4131241.
 */
export async function POST() {
  return NextResponse.json(
    { error: 'Builder attribution signing is not available' },
    { status: 503 },
  );
}

export async function GET() {
  return NextResponse.json(
    { error: 'Builder attribution signing is not available' },
    { status: 503 },
  );
}
