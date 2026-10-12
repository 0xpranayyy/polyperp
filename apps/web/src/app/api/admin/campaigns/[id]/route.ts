import { NextResponse, type NextRequest } from 'next/server';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { emailFeatureEnabled } from '@/lib/server/email/notify';
import { getSubscription, maskEmail } from '@/lib/server/email/subscriptions';
import { audience, getCampaign, runCampaign, saveCampaign, setEnabled } from '@/lib/server/email/campaigns';
import { resendCampaignSender } from '@/lib/server/email/campaign-send';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Campaign actions (operators): `save`, `enable`, `disable`, `preview`
 * (audience size and a few masked addresses), `test` (to your own confirmed
 * email only) and `send` (a broadcast now, or an automated campaign's run now).
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  const id = Number((await ctx.params).id);
  try {
    if (!Number.isInteger(id) || id <= 0) throw new RewardsError('campaign_not_found', 404);
    const db = await rewardsDb();
    const b = await readJson(req);
    switch (b.action) {
      case 'save':
        await saveCampaign(db, gate.address, id, b);
        await audit(db, gate.address, 'campaign_saved', { campaignId: id });
        return NextResponse.json({ ok: true }, { headers: noStore });
      case 'enable':
      case 'disable':
        await setEnabled(db, id, b.action === 'enable');
        await audit(db, gate.address, `campaign_${b.action}d`, { campaignId: id });
        return NextResponse.json({ ok: true }, { headers: noStore });
      case 'preview': {
        const c = await getCampaign(db, id);
        const people = await audience(db, c.segment);
        return NextResponse.json({ audience: people.length, sample: people.slice(0, 5).map((p) => maskEmail(p.email)) }, { headers: noStore });
      }
      case 'test': {
        if (!emailFeatureEnabled()) throw new RewardsError('email_not_configured', 409);
        const own = await getSubscription(db, gate.address);
        if (!own?.verified) throw new RewardsError('verify_your_own_email_first', 400);
        await resendCampaignSender({ address: own.address, email: own.email }, await getCampaign(db, id));
        return NextResponse.json({ ok: true, to: maskEmail(own.email) }, { headers: noStore });
      }
      case 'send': {
        if (!emailFeatureEnabled()) throw new RewardsError('email_not_configured', 409);
        const c = await getCampaign(db, id);
        await audit(db, gate.address, 'campaign_send_started', { campaignId: id, name: c.name });
        const result = await runCampaign(db, c, resendCampaignSender, { pauseMs: 550 });
        await audit(db, gate.address, 'campaign_send_finished', { ...result });
        return NextResponse.json(result, { headers: noStore });
      }
      default:
        throw new RewardsError('unknown_action', 400);
    }
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    throw e;
  }
}
