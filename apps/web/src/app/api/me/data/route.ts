import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore, sessionAddress } from '@/lib/server/rewards/http';
import { RewardsError } from '@/lib/server/rewards/service';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { rateLimited } from '@/lib/server/rate-limit';
import { deleteAccountData, exportAccountData } from '@/lib/server/account-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const enabled = () => !!process.env.DATABASE_URL?.trim() && (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32;

/** Cheap availability check for the Settings UI: 404 off, 401 signed out, 204 ready. */
export async function HEAD(req: NextRequest) {
  if (!enabled()) return new NextResponse(null, { status: 404, headers: noStore });
  return new NextResponse(null, { status: (await sessionAddress(req)) ? 204 : 401, headers: noStore });
}

/** Download everything PerpsX's server stores for the signed-in wallet. */
export async function GET(req: NextRequest) {
  if (!enabled()) return NextResponse.json({ error: 'not_available' }, { status: 404, headers: noStore });
  const address = await sessionAddress(req);
  if (!address) return NextResponse.json({ error: 'sign_in_required' }, { status: 401, headers: noStore });
  if (await rateLimited(`me-data:${address}`, 10)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore });
  const data = await exportAccountData(await rewardsDb(), address);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: { ...noStore, 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="perpsx-data-${address.slice(0, 8)}.json"` },
  });
}

/** Delete everything PerpsX's server stores for the signed-in wallet. */
export async function DELETE(req: NextRequest) {
  if (!enabled()) return NextResponse.json({ error: 'not_available' }, { status: 404, headers: noStore });
  try { assertSameOrigin(req); } catch (e) { if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore }); throw e; }
  const address = await sessionAddress(req);
  if (!address) return NextResponse.json({ error: 'sign_in_required' }, { status: 401, headers: noStore });
  await deleteAccountData(await rewardsDb(), address);
  return NextResponse.json({ ok: true }, { headers: noStore });
}
