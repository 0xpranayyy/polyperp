import { NextResponse, type NextRequest } from 'next/server';
import { KOL_COOKIE, readKolCookie } from '@/lib/server/kol-attribution';
import { rewardsReadDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store, max-age=0' };
  try {
    const touch = readKolCookie(req.cookies.get(KOL_COOKIE)?.value);
    if (!touch) return NextResponse.json({ invitation: null }, { headers });
    const [row] = await (await rewardsReadDb()).query<{
      creator: string;
      campaign: string;
      link_label: string;
      eligible: boolean;
    }>(
      `select k.name as creator, c.name as campaign, l.label as link_label,
              (l.active and c.status = 'active' and k.status = 'active'
               and (c.starts_at is null or c.starts_at <= now())
               and (c.ends_at is null or c.ends_at > now())) as eligible
         from kol_links l
         join kol_campaigns c on c.id = l.campaign_id
         join kol_creators k on k.id = c.creator_id
        where l.id = $1`,
      [touch.linkId],
    );
    const invitation = row ? {
      inviter: row.creator,
      campaign: row.campaign,
      linkLabel: row.link_label,
      eligible: row.eligible,
    } : null;
    return NextResponse.json({ invitation, verified: Boolean(row) }, { headers });
  } catch {
    // A failed attribution lookup must not block sign-in or trading access.
    return NextResponse.json({ invitation: null, unavailable: true }, { headers });
  }
}
