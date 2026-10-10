import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { gateAdmin } from '@/lib/server/admin/auth';
import { auditLog } from '@/lib/server/admin/controls';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Operator actions, newest first. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ entries: [], available: false }, { headers: noStore });
  return NextResponse.json({ entries: await auditLog(await rewardsDb()), available: true }, { headers: noStore });
}
