import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { gateAdmin } from '@/lib/server/admin/auth';
import { emailFeatureEnabled } from '@/lib/server/email/notify';
import { getSubscription, verifiedSubscribers } from '@/lib/server/email/subscriptions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Subscriber counts for the dashboard. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!emailFeatureEnabled()) return NextResponse.json({ enabled: false }, { headers: noStore });
  const db = await rewardsDb();
  const [row] = await db.query<{ total: string | number; verified: string | number }>(
    'select count(*) as total, count(verified_at) as verified from email_subscriptions');
  const product = (await verifiedSubscribers(db, 'product')).length;
  const own = await getSubscription(db, gate.address);
  return NextResponse.json({ enabled: true, total: Number(row.total), verified: Number(row.verified), productOptIn: product, ownEmailVerified: !!own?.verified }, { headers: noStore });
}

// Sending product email lives in /api/admin/campaigns, which applies the
// opt-in, restriction and frequency-cap rules in one place.
