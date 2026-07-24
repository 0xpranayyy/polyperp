import { NextResponse } from 'next/server';

/**
 * Disabled: this previously returned the raw relayer secret key to any
 * unauthenticated caller (curl the route, get the key). There is no safe way
 * to hand a relayer credential to the browser — Polymarket's own docs say
 * never to put a Relayer API Key in client-side code. Gasless deposits need
 * a server-side transaction relay instead, not a "give the browser the key"
 * pattern. Until that's built, this route stays disabled.
 */
export async function GET() {
  return NextResponse.json({ error: 'Gasless relayer not available' }, { status: 503 });
}
