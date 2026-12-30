import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore, readJson, sessionAddress } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { rateLimited } from '@/lib/server/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const wallet = await sessionAddress(req);
    if (!wallet) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: noStore });
    if (await rateLimited(`order-diagnostic:${wallet}`, 60)) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: noStore });
    }
    const body = await readJson(req);
    const text = (v: unknown) => typeof v === 'string' && /^[a-z0-9_.-]{1,64}$/i.test(v) ? v : null;
    const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
    const diagnostic = {
      marketId: text(body.marketId), instrumentId: number(body.instrumentId),
      type: text(body.type), side: text(body.side), quantity: number(body.quantity),
      price: number(body.price), leverage: number(body.leverage), collateral: number(body.collateral),
      requiredMargin: number(body.requiredMargin), platformFee: number(body.platformFee),
      builderRate: number(body.builderRate), approved: typeof body.approved === 'boolean' ? body.approved : null,
      clientOrderId: text(body.clientOrderId), submitted: body.submitted === true,
      venueCode: text(body.venueCode), venueMessage: text(body.venueMessage), status: number(body.status),
    };
    const db = await rewardsDb();
    await db.query('insert into perps_order_diagnostics (id, wallet, diagnostic) values ($1,$2,$3::jsonb)',
      [crypto.randomUUID(), wallet.toLowerCase(), JSON.stringify(diagnostic)]);
    return new NextResponse(null, { status: 204, headers: noStore });
  } catch {
    return NextResponse.json({ error: 'diagnostics_unavailable' }, { status: 503, headers: noStore });
  }
}
