import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { runHealthChecks } from '@/lib/server/admin/health';
import { recordChecks } from '@/lib/server/status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(req.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Records one round of dependency checks for the status page history. Runs
 * every 5 minutes from Vercel Cron with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ skipped: 'no database' });
  const checks = await runHealthChecks();
  const recorded = await recordChecks(await rewardsDb(), checks);
  return NextResponse.json({ recorded, checks: checks.map((c) => ({ key: c.key, status: c.status, latencyMs: c.latencyMs })) });
}
