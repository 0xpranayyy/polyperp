import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore, readJson, sessionAddress } from '@/lib/server/rewards/http';
import { RewardsError } from '@/lib/server/rewards/service';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { rateLimited } from '@/lib/server/rate-limit';
import { MAX_BATCH, parseActivity, recordActivity } from '@/lib/server/activity/ingest';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clientIp = (req: NextRequest) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';

/**
 * The app reporting what happens on PerpsX, for the team dashboard.
 * `{ pageView: true }` counts one anonymous page view. `{ address, events }`
 * stores activity for a wallet; it is marked verified only when this browser
 * is signed in as that wallet. A missing database is reported as unavailable
 * so the browser can retain and retry telemetry rather than silently drop it.
 */
export async function POST(req: NextRequest) {
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ error: 'activity_storage_unavailable' }, { status: 503, headers: noStore });
  try {
    assertSameOrigin(req);
    if (await rateLimited(`activity:${clientIp(req)}`, 120)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore });
    const body = await readJson(req);
    const db = await rewardsDb();

    if (body.pageView === true) {
      await db.query(
        `insert into page_views (hour, count) values (date_trunc('hour', now()), 1)
         on conflict (hour) do update set count = page_views.count + 1`);
      return new NextResponse(null, { status: 204 });
    }

    const beta = await requireBetaApi(req, { recovery: true });
    if (!beta.ok) return beta.response;

    const raw = Array.isArray(body.events) ? body.events.slice(0, MAX_BATCH) : [];
    const events = raw.map((e) => parseActivity(e)).filter((e) => e !== null);
    if (!events.length) return new NextResponse(null, { status: 204 });
    const claimed = typeof body.address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(body.address) ? body.address.toLowerCase() : null;
    const session = claimed ? await sessionAddress(req) : null;
    await recordActivity(db, claimed, !!session && session === claimed, events);
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    console.error('[activity]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'internal' }, { status: 500, headers: noStore });
  }
}
