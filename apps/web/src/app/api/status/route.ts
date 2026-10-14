import { NextResponse } from 'next/server';
import { loadPublicStatus } from '@/lib/server/status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Public status as JSON: overall state, components with 90-day uptime, and
 * recent incidents. External monitors can watch `overall`.
 */
export async function GET() {
  return NextResponse.json(await loadPublicStatus(), {
    headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' },
  });
}
