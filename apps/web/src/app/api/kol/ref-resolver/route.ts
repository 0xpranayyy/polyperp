import { NextResponse, type NextRequest } from 'next/server';
import { rewardsReadDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const validCode = (value: string) => /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/i.test(value);

/** Route branded root links to KOL attribution without breaking Rewards ?ref= links. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('ref')?.trim() ?? '';
  const headers = { 'Cache-Control': 'no-store' };
  if (!validCode(code)) return NextResponse.json({ kol: false }, { headers });

  try {
    const [row] = await (await rewardsReadDb()).query<{ present: boolean; rewards_present: boolean }>(
      `select exists(select 1 from kol_links where code = $1) as present,
              exists(select 1 from rewards_accounts where referral_code = upper($1)) as rewards_present`,
      [code.toLowerCase()],
    );
    if (row?.present && !row.rewards_present) {
      return NextResponse.json({ kol: true }, { headers });
    }
  } catch {
    // Keep legacy Rewards links usable during a temporary KOL database outage.
  }
  return NextResponse.json({ kol: false }, { headers });
}
