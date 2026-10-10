import { NextResponse } from 'next/server';
import { readOpsFlags } from '@/lib/server/ops';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public operational status: pause switches and the site-wide notice. */
export async function GET() {
  return NextResponse.json(await readOpsFlags(), {
    headers: { 'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=30' },
  });
}
