import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { gateAdmin } from '@/lib/server/admin/auth';
import { byAssetClass, monitorMarkets } from '@/lib/server/admin/market-monitor';
import { getPublicMarkets } from '@/lib/server/public-markets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** External market data is fetched only when the Markets tab is opened. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  try {
    const rows = monitorMarkets(await getPublicMarkets());
    return NextResponse.json({
      rows,
      classes: byAssetClass(rows),
      totals: {
        count: rows.length,
        volume24h: rows.reduce((s, r) => s + r.volume24h, 0),
        openInterest: rows.reduce((s, r) => s + r.openInterestUsd, 0),
        flagged: rows.filter((r) => r.flags.length > 0).length,
      },
      generatedAt: Date.now(),
    }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: 'markets_unavailable' }, { status: 503, headers: noStore });
  }
}
