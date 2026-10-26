import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { pruneActivity } from '@/lib/server/activity/retention';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const provided = Buffer.from(req.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

/** Daily privacy retention: aggregate and remove raw activity older than 12 months. */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ skipped: 'no database' }, { status: 503 });
  const result = await pruneActivity(await rewardsDb());
  return NextResponse.json(result, { headers: { 'cache-control': 'private, no-store' } });
}
