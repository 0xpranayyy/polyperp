import { NextResponse, type NextRequest } from 'next/server';
import { noStore, sessionAddress } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { adminAddresses, configChecklist, dbStats } from '@/lib/server/admin/summary';
import { readOpsFlags } from '@/lib/server/ops';
import { getPublicMarkets } from '@/lib/server/public-markets';
import { rateLimited } from '@/lib/server/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Team dashboard data. Wallet sign-in plus the ADMIN_ADDRESSES allow-list. */
export async function GET(req: NextRequest) {
  const allowed = adminAddresses();
  if (allowed.size === 0) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
  const address = (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32 ? await sessionAddress(req) : null;
  if (!address) return NextResponse.json({ error: 'sign_in_required' }, { status: 401, headers: noStore });
  if (!allowed.has(address)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
  if (await rateLimited(`admin:${address}`, 30)) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore });

  const [ops, markets, db] = await Promise.all([
    readOpsFlags(),
    getPublicMarkets().then((ms) => ({
      count: ms.length,
      volume24h: ms.reduce((s, m) => s + m.volume24h, 0),
      openInterest: ms.reduce((s, m) => s + m.openInterest * m.markPrice, 0),
      closeOnly: ms.filter((m) => m.closeOnly).length,
    })).catch(() => null),
    process.env.DATABASE_URL ? rewardsDb().then(dbStats).catch(() => null) : Promise.resolve(null),
  ]);
  return NextResponse.json({ address, ops, config: configChecklist(), markets, db, generatedAt: Date.now() }, { headers: noStore });
}
