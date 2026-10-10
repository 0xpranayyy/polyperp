import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { gateAdmin } from '@/lib/server/admin/auth';
import { runHealthChecks } from '@/lib/server/admin/health';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Live latency and status of every dependency. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  return NextResponse.json({ checks: await runHealthChecks(), checkedAt: Date.now() }, { headers: noStore });
}
