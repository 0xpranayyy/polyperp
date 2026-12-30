import { NextResponse, type NextRequest } from 'next/server';
import { requireBetaApi } from '@/lib/server/beta/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { assertSameOrigin, noStore } from '@/lib/server/rewards/http';
import { rateLimited } from '@/lib/server/rate-limit';
import { parseAttempt, recordAttempt } from '@/lib/server/funding/attempts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireBetaApi(req, { recovery: true });
  if (!auth.ok) return auth.response;
  const wallet = req.nextUrl.searchParams.get('wallet')?.toLowerCase();
  if (!wallet || !/^0x[\da-f]{40}$/.test(wallet)) return new NextResponse(null, { status: 400 });
  if (await rateLimited(`funding-read:${auth.userId}`, 90)) return new NextResponse(null, { status: 429 });
  const attempts = await (
    await rewardsDb()
  ).query(
    `select attempt_id as id, wallet, kind, amount_base::text as "amountBase",
      intent, reference, (extract(epoch from created_at)*1000)::bigint::text as started
      from funding_attempts where owner_user_id=$1 and wallet=$2 and kind <> 'handoff' and state in ('reserved','submitted')`,
    [auth.userId, wallet],
  );
  return NextResponse.json({ attempts }, { headers: noStore });
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
  } catch {
    return new NextResponse(null, { status: 403 });
  }
  const auth = await requireBetaApi(req, { recovery: true });
  if (!auth.ok) return auth.response;
  if (await rateLimited(`funding-write:${auth.userId}`, 90)) return new NextResponse(null, { status: 429 });
  const raw = await req.text();
  if (raw.length > 2048) return new NextResponse(null, { status: 413 });
  let attempt;
  try {
    attempt = parseAttempt(JSON.parse(raw));
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!attempt) return new NextResponse(null, { status: 400 });
  if (auth.recoveryOnly && attempt.kind === 'deposit' && attempt.state === 'reserved')
    return new NextResponse(null, { status: 403 });
  const saved = await recordAttempt(await rewardsDb(), auth.userId, attempt);
  return new NextResponse(null, { status: saved ? 204 : 409, headers: noStore });
}
