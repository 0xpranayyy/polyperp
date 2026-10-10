import { NextResponse } from 'next/server';
import { recordEvent } from '@/lib/server/admin/events';
import { noStore, readJson, requireSession, rewardsRoute } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { joinRewards } from '@/lib/server/rewards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = rewardsRoute(async (req) => {
  const address = await requireSession(req);
  const body = await readJson(req);
  const result = await joinRewards(await rewardsDb(), {
    address,
    referralCode: typeof body.referralCode === 'string' ? body.referralCode.trim().toUpperCase() : null,
    tradingAccount: typeof body.tradingAccount === 'string' ? body.tradingAccount : null,
    now: Date.now(),
  });
  if (result.created) recordEvent('rewards_join');
  return NextResponse.json(result, { headers: noStore });
});
