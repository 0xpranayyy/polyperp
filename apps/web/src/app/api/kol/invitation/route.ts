import { NextResponse, type NextRequest } from 'next/server';
import { KOL_COOKIE, KOL_INVITATION_COOKIE, readKolCookie } from '@/lib/server/kol-attribution';
import { rewardsReadDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store, max-age=0' };
  try {
    const firstTouch = readKolCookie(req.cookies.get(KOL_COOKIE)?.value);
    const currentLink = readKolCookie(req.cookies.get(KOL_INVITATION_COOKIE)?.value) ?? firstTouch;
    if (!currentLink) return NextResponse.json({ invitation: null }, { headers });
    const [row] = await (await rewardsReadDb()).query<{
      creator: string;
      current_link_id: string;
      first_touch_link_id: string | null;
      first_touch_creator: string | null;
      link_eligible: boolean;
      first_touch_eligible: boolean | null;
    }>(
      `select current_creator.name as creator,
              l.id::text as current_link_id,
              first_link.id::text as first_touch_link_id,
              first_creator.name as first_touch_creator,
              (l.active and c.status = 'active' and current_creator.status = 'active'
               and (c.starts_at is null or c.starts_at <= now())
               and (c.ends_at is null or c.ends_at > now())) as link_eligible,
              (first_link.active and first_campaign.status = 'active' and first_creator.status = 'active'
               and (first_campaign.starts_at is null or first_campaign.starts_at <= now())
               and (first_campaign.ends_at is null or first_campaign.ends_at > now())) as first_touch_eligible
         from kol_links l
         join kol_campaigns c on c.id = l.campaign_id
         join kol_creators current_creator on current_creator.id = c.creator_id
         left join kol_links first_link on first_link.id = $2
         left join kol_campaigns first_campaign on first_campaign.id = first_link.campaign_id
         left join kol_creators first_creator on first_creator.id = first_campaign.creator_id
        where l.id = $1`,
      [currentLink.linkId, firstTouch?.linkId ?? currentLink.linkId],
    );
    const firstTouchDiffers = Boolean(row?.first_touch_link_id && row.first_touch_link_id !== row.current_link_id);
    const invitation = row ? {
      inviter: row.creator,
      // Beta admission follows the immutable first-touch cookie. A later
      // link can identify its inviter in the welcome UI but cannot replace
      // the original signup attribution or change its eligibility.
      eligible: firstTouchDiffers ? row.first_touch_eligible === true : row.link_eligible,
      firstTouchInviter: row.first_touch_creator,
      firstTouchDiffers,
    } : null;
    return NextResponse.json({ invitation, verified: Boolean(row) }, { headers });
  } catch {
    // A failed attribution lookup must not block sign-in or trading access.
    return NextResponse.json({ invitation: null, unavailable: true }, { headers });
  }
}
