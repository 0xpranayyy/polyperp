import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { fillCoverage } from '@/lib/server/fill-coverage';
import { builderAnalyticsReadDb, rewardsDb } from '@/lib/server/rewards/postgres';
import { scanError, scanVenue } from "@/lib/server/venue-scan";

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

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const started = Date.now();
  const db = await rewardsDb();
  const result = await scanVenue(db);
  const [summary] = await db.query(`select count(*)::int accounts,
    count(*) filter(where synced is not null)::int synced,
    (select count(*)::int from venue_fill) fills from venue_scan`);
  // Aggregate audit only. Never log wallet, order or trade identifiers.
  if (Date.now() - started < 45000) {
    try {
      const ledger = await builderAnalyticsReadDb();
      const [state] = await ledger.query<{ synced: string }>(
        'select last_rest_sync_at synced from perps_builder_ingestion_state where singleton and configured and last_error is null');
      const now = Date.now();
      const { matched, pending, review, unlinked, venue, truncated, evidence } = await fillCoverage(db, ledger, {
        start: new Date(now - 30 * 86400000).toISOString(), end: new Date(now).toISOString(),
      }, state?.synced);
      console.info('venue-coverage', JSON.stringify({ matched, pending, review, unlinked, venue, truncated, evidence }));
    } catch (error) { console.warn('venue-coverage unavailable', scanError(error)); }
  }
  console.info('venue-scan', JSON.stringify({ ...result, ...summary }));
  return NextResponse.json(result, { headers: { 'cache-control': 'private, no-store' },
    status: result.failed && !result.pages ? 503 : 200 });
}
