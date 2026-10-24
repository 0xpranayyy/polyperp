import { NextResponse, type NextRequest } from 'next/server';
import { BETA_SESSION_COOKIE, readBetaSession } from '@/lib/server/beta/auth';
import { betaErrorResponse, betaNoStore } from '@/lib/server/beta/http';
import { betaProfile } from '@/lib/server/beta/service';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = await readBetaSession(req.cookies.get(BETA_SESSION_COOKIE)?.value);
  if (!userId) return NextResponse.json({ authenticated: false }, { status: 401, headers: betaNoStore });
  try {
    return NextResponse.json({ authenticated: true, ...(await betaProfile(await rewardsDb(), userId)) }, { headers: betaNoStore });
  } catch (error) {
    return betaErrorResponse(error);
  }
}
