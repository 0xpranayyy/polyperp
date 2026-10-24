import { NextResponse } from 'next/server';
import { rewardsRoute } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { getLeaderboard } from '@/lib/server/rewards/service';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Public and identical for every viewer, so the CDN can cache it. The client
 * marks its own row; a per-viewer `isYou` here would be served from cache to
 * the wrong people because the CDN does not vary on cookies.
 */
export const GET = rewardsRoute(async (req) => {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  const scope = req.nextUrl.searchParams.get('scope') === 'all' ? 'all' : 'season';
  const board = await getLeaderboard(await rewardsDb(), scope, Date.now());
  return NextResponse.json(board, { headers: { 'Cache-Control': 'private, no-store' } });
});
