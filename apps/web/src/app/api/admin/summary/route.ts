import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { configChecklist } from '@/lib/server/admin/summary';
import { gateAdmin } from '@/lib/server/admin/auth';
import { controlsConfigured } from '@/lib/server/admin/controls';
import { readOpsFlags } from '@/lib/server/ops';
import { readBuilderFee } from '@/lib/server/builder-fee';
import { parseCountryList, POLYMARKET_CLOSE_ONLY_COUNTRIES, POLYMARKET_FULL_BLOCK_COUNTRIES } from '@/lib/geo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Team dashboard data: operations, markets, users and configuration. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;

  const [ops, builderFee] = await Promise.all([
    readOpsFlags(),
    readBuilderFee(),
  ]);

  return NextResponse.json({
    address: gate.address,
    role: gate.role,
    ops,
    builderFee,
    controlsConfigured: controlsConfigured(),
    config: configChecklist(),
    geo: {
      blocked: [...new Set([...POLYMARKET_FULL_BLOCK_COUNTRIES, ...parseCountryList(process.env.GEO_BLOCKED_COUNTRIES)])],
      closeOnly: [...new Set([...POLYMARKET_CLOSE_ONLY_COUNTRIES, ...parseCountryList(process.env.GEO_CLOSE_ONLY_COUNTRIES)])],
    },
    deployment: {
      environment: process.env.VERCEL_ENV ?? (process.env.NODE_ENV === 'production' ? 'local production build' : 'local development'),
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      branch: process.env.VERCEL_GIT_COMMIT_REF ?? null,
      region: process.env.VERCEL_REGION ?? null,
      version: process.env.NEXT_PUBLIC_APP_VERSION ?? null,
    },
    generatedAt: Date.now(),
  }, { headers: noStore });
}
