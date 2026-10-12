import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { gateAdmin } from '@/lib/server/admin/auth';
import { dataHealth } from '@/lib/server/admin/data-health';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** Backups, restore drill, rewards integrity and database size. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  const db = process.env.DATABASE_URL?.trim() ? await rewardsDb() : null;
  return NextResponse.json(await dataHealth(db), { headers: noStore });
}
