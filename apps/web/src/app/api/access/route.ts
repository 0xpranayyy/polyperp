import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { rateLimited } from '@/lib/server/rate-limit';
import { isRestricted } from '@/lib/server/admin/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Whether PerpsX restricts this wallet. The app uses it to block new positions (closing always works). */
export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get('address')?.toLowerCase() ?? '';
  if (!/^0x[0-9a-f]{40}$/.test(address) || !process.env.DATABASE_URL?.trim()) return NextResponse.json({ restricted: false }, { headers: noStore });
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (await rateLimited(`access:${ip}`, 60)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore });
  try {
    return NextResponse.json({ restricted: await isRestricted(await rewardsDb(), address) }, { headers: noStore });
  } catch {
    // Fail open: a database problem must not lock people out of their own positions.
    return NextResponse.json({ restricted: false }, { headers: noStore });
  }
}
