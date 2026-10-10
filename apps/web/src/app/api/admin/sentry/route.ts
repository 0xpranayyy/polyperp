import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { gateAdmin } from '@/lib/server/admin/auth';
import { sentrySummary } from '@/lib/server/admin/sentry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Error volume and top issues from Sentry. The token never leaves the server. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  return NextResponse.json(await sentrySummary(), { headers: noStore });
}
