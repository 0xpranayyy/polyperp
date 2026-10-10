import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { getPrefs } from '@/lib/server/sync/prefs';
import { getPublicMarkets } from '@/lib/server/public-markets';
import { APP_URL } from '@/lib/brand';
import { emailFeatureEnabled, sendPriceAlertEmail } from '@/lib/server/email/notify';
import { dueAlerts, parseSyncedAlerts } from '@/lib/server/email/alerts';
import { verifiedSubscribers } from '@/lib/server/email/subscriptions';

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
 * Emails price alerts even when no PerpsX tab is open. Alerts come from the
 * user's synced preferences; marks from Polymarket's public API. Call every
 * few minutes from a scheduler with `Authorization: Bearer $CRON_SECRET`
 * (Vercel Cron sends this header automatically).
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!emailFeatureEnabled()) return NextResponse.json({ skipped: 'email not configured' });
  const db = await rewardsDb();
  const subs = await verifiedSubscribers(db, 'priceAlerts');
  if (subs.length === 0) return NextResponse.json({ checked: 0, sent: 0 });
  const marks = new Map((await getPublicMarkets()).map((m) => [m.id, m.markPrice]));
  let sent = 0;
  let failed = 0;
  for (const sub of subs) {
    const alerts = parseSyncedAlerts((await getPrefs(db, sub.address)).alerts?.value);
    for (const { alert, mark } of dueAlerts(alerts, marks)) {
      try { if (await sendPriceAlertEmail(db, APP_URL, sub, alert, mark)) sent++; } catch { failed++; }
    }
  }
  return NextResponse.json({ checked: subs.length, sent, failed });
}
