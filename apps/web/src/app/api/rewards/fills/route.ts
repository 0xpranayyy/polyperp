import { NextResponse } from 'next/server';
import { noStore, readJson, requireSession, rewardsRoute } from '@/lib/server/rewards/http';
import { polymarketVerifier } from '@/lib/server/rewards/polymarket-verifier';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { ingestFills } from '@/lib/server/rewards/service';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** Score fills the trader's browser reports, after checking each against the public trade tape. */
export const POST = rewardsRoute(async (req) => {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const address = await requireSession(req);
  const body = await readJson(req);
  const result = await ingestFills(await rewardsDb(), {
    address,
    fills: body.fills,
    now: Date.now(),
    verifier: polymarketVerifier,
  });
  return NextResponse.json(result, { headers: noStore });
});
