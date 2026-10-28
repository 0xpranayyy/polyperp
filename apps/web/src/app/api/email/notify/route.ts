import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { rateLimited } from '@/lib/server/rate-limit';
import { sendLiquidationEmail, type LiquidationPayload } from '@/lib/server/email/notify';
import { gateEmail, originOf } from '@/lib/server/email/http';
import { getSubscription } from '@/lib/server/email/subscriptions';
import { requireBetaApi } from '@/lib/server/beta/http';
import { isNearLiquidation } from '@/lib/risk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/**
 * The browser reports a position close to liquidation; the warning goes only
 * to the signed-in wallet's own verified email, at most once per market and
 * side every 6 hours.
 */
export async function POST(req: NextRequest) {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const gate = await gateEmail(req);
  if (!gate.ok) return gate.response;
  const address = gate.address!;
  if (await rateLimited(`email-notify:${address}`, 20, 60 * 60 * 1000)) return NextResponse.json({ error: 'too_many_requests' }, { status: 429, headers: noStore });
  const b = await req.json().catch(() => ({}));
  const p: LiquidationPayload = {
    marketId: String(b.marketId ?? '').slice(0, 20), symbol: String(b.symbol ?? '').slice(0, 30),
    side: b.side === 'short' ? 'short' : 'long', size: num(b.size), leverage: num(b.leverage),
    markPrice: num(b.markPrice), liquidationPrice: num(b.liquidationPrice), margin: num(b.margin),
  };
  if (!/^[A-Za-z0-9-]+$/.test(p.marketId) || !/^[A-Z0-9.-]+$/i.test(p.symbol) || [p.size, p.leverage, p.markPrice, p.liquidationPrice, p.margin].some((v) => !(v > 0))) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400, headers: noStore });
  }
  if (!isNearLiquidation(p.markPrice, p.liquidationPrice, p.side)) {
    return NextResponse.json({ sent: false, reason: 'not_near_liquidation' }, { headers: noStore });
  }
  const db = await rewardsDb();
  const sub = await getSubscription(db, address);
  if (!sub?.verified) return NextResponse.json({ sent: false, reason: 'no_verified_email' }, { headers: noStore });
  const sent = await sendLiquidationEmail(db, originOf(req), sub, p).catch(() => false);
  return NextResponse.json({ sent }, { headers: noStore });
}
