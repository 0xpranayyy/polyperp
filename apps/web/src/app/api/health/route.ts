import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Liveness for an external uptime monitor: answers 200 whenever the PerpsX
 * app itself is serving. It checks no dependencies (see /api/status for those),
 * so it is cheap to call every minute.
 */
export function GET() {
  return NextResponse.json({ ok: true, at: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
}
