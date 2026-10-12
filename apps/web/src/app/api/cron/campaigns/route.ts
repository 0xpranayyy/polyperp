import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { audit } from '@/lib/server/admin/controls';
import { emailFeatureEnabled } from '@/lib/server/email/notify';
import { runAutomations } from '@/lib/server/email/campaigns';
import { resendCampaignSender } from '@/lib/server/email/campaign-send';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(req.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Daily (Vercel Cron): every enabled automated campaign, within the frequency cap. */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!emailFeatureEnabled()) return NextResponse.json({ skipped: 'email not configured' });
  const db = await rewardsDb();
  const results = await runAutomations(db, resendCampaignSender, { pauseMs: 550 });
  if (results.some((r) => r.sent || r.failed)) await audit(db, 'system:cron', 'campaign_automations_ran', { results });
  return NextResponse.json({ results });
}
