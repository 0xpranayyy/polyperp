import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { configChecklist, dbStats } from '@/lib/server/admin/summary';
import { gateAdmin } from '@/lib/server/admin/auth';
import { byAssetClass, monitorMarkets } from '@/lib/server/admin/market-monitor';
import { growthMetrics } from '@/lib/server/admin/metrics';
import { controlsConfigured } from '@/lib/server/admin/controls';
import { readOpsFlags } from '@/lib/server/ops';
import { readBuilderFee } from '@/lib/server/builder-fee';
import { getPublicMarkets } from '@/lib/server/public-markets';
import { parseCountryList } from '@/lib/geo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Team dashboard data: operations, markets, users and configuration. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;

  const hasDb = !!process.env.DATABASE_URL?.trim();
  const [ops, builderFee, markets, db, growth] = await Promise.all([
    readOpsFlags(),
    readBuilderFee(),
    getPublicMarkets().then((ms) => {
      const rows = monitorMarkets(ms);
      return {
        rows,
        classes: byAssetClass(rows),
        totals: {
          count: rows.length,
          volume24h: rows.reduce((s, r) => s + r.volume24h, 0),
          openInterest: rows.reduce((s, r) => s + r.openInterestUsd, 0),
          flagged: rows.filter((r) => r.flags.length > 0).length,
        },
      };
    }).catch(() => null),
    hasDb ? rewardsDb().then(dbStats).catch(() => null) : Promise.resolve(null),
    hasDb ? rewardsDb().then((d) => growthMetrics(d)).catch(() => null) : Promise.resolve(null),
  ]);

  return NextResponse.json({
    address: gate.address,
    role: gate.role,
    ops,
    builderFee,
    controlsConfigured: controlsConfigured(),
    config: configChecklist(),
    geo: { blocked: [...parseCountryList(process.env.GEO_BLOCKED_COUNTRIES)] },
    deployment: {
      environment: process.env.VERCEL_ENV ?? (process.env.NODE_ENV === 'production' ? 'local production build' : 'local development'),
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      branch: process.env.VERCEL_GIT_COMMIT_REF ?? null,
      region: process.env.VERCEL_REGION ?? null,
      version: process.env.NEXT_PUBLIC_APP_VERSION ?? null,
    },
    markets,
    db,
    growth,
    generatedAt: Date.now(),
  }, { headers: noStore });
}
