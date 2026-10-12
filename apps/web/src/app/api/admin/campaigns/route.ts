import { NextResponse, type NextRequest } from 'next/server';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { emailFeatureEnabled } from '@/lib/server/email/notify';
import { FREQUENCY_CAP_DAYS, SEGMENTS, listCampaigns, saveCampaign } from '@/lib/server/email/campaigns';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Campaigns with their current audience size, plus the segment catalogue. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ available: false }, { headers: noStore });
  const db = await rewardsDb();
  const [optIn] = await db.query<{ n: unknown }>("select count(*) as n from email_subscriptions where verified_at is not null and coalesce((prefs->>'product')::boolean, false)");
  return NextResponse.json({
    available: true, emailEnabled: emailFeatureEnabled(), segments: SEGMENTS, frequencyCapDays: FREQUENCY_CAP_DAYS,
    optedIn: Number(optIn.n), campaigns: await listCampaigns(db),
  }, { headers: noStore });
}

/** Create a campaign (operators). New campaigns start disabled. */
export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    const db = await rewardsDb();
    const id = await saveCampaign(db, gate.address, null, await readJson(req));
    await audit(db, gate.address, 'campaign_created', { campaignId: id });
    return NextResponse.json({ id }, { headers: noStore });
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    throw e;
  }
}
