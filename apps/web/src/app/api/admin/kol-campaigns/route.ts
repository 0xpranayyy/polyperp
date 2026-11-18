import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { builderAnalyticsReadDb, rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { builderAnalytics } from '@/lib/server/builder-analytics';
import { readBuilderFee } from '@/lib/server/builder-fee';
import { createKolCampaign, isKolPeriod, kolAttributionReady, kolReceiptMappingHealth, listKolCampaigns, listKolCreatorAnalytics, listKolCreators, type KolCreateInput, type KolPeriod } from '@/lib/server/kol-attribution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ available: false }, { headers: noStore });
  let stage = 'rewards_database';
  try {
  const params = req.nextUrl.searchParams;
  const page = Math.max(1, Math.min(10_000, Number(params.get('page')) || 1));
  const pageSize = Math.max(1, Math.min(50, Number(params.get('pageSize')) || 25));
  const candidatePeriod = params.get('period');
  const period: KolPeriod = isKolPeriod(candidatePeriod) ? candidatePeriod : '30d';
  const search = (params.get('q') ?? '').trim().slice(0, 80);
  const db = await rewardsDb();
  // Fee status is only needed to qualify receipt metrics; it must not take the
  // campaign funnel offline when the unrelated ops-status source is unavailable.
  let feeActive = false;
  try { feeActive = (await readBuilderFee()).active !== null; } catch { /* fail closed for verified receipt metrics */ }
  let receiptDb: Awaited<ReturnType<typeof builderAnalyticsReadDb>> | undefined;
  let analytics: Awaited<ReturnType<typeof builderAnalytics>> | null = null;
  let mappingHealth: Awaited<ReturnType<typeof kolReceiptMappingHealth>> = { available: false, syncedAt: null, receiptCoverageFrom: null, reason: 'Dedicated builder analytics read access is not configured.' };
  try { receiptDb = await builderAnalyticsReadDb(); analytics = await builderAnalytics(receiptDb, '7d', Date.now(), feeActive); mappingHealth = await kolReceiptMappingHealth(receiptDb); } catch { /* Keep funnel metrics available when receipt storage is unavailable. */ }
  let receiptMetricsAvailable = Boolean(analytics?.receiptMetricsAvailable && mappingHealth.available);
  stage = 'kol_queries';
  let receiptMetricsFailureReason: string | null = null;
  const loadDashboard = (withReceipts: boolean) => Promise.all([
    listKolCampaigns(db, { page, pageSize, search, period, receiptMetricsAvailable: withReceipts }, receiptDb),
    listKolCreatorAnalytics(db, period, withReceipts, Date.now(), receiptDb),
    listKolCreators(db),
  ]);
  let dashboard: Awaited<ReturnType<typeof loadDashboard>>;
  try {
    dashboard = await loadDashboard(receiptMetricsAvailable);
  } catch (error) {
    if (!receiptMetricsAvailable) throw error;
    // Receipt enrichment is optional. A cross-database permission/schema issue
    // must not take the KOL campaign and code-management dashboard offline.
    const cause = error as { name?: unknown; code?: unknown };
    console.error('[admin kol receipt enrichment]', {
      errorName: typeof cause?.name === 'string' ? cause.name : 'UnknownError',
      sqlState: typeof cause?.code === 'string' && /^[0-9A-Z]{5}$/.test(cause.code) ? cause.code : undefined,
    });
    receiptMetricsFailureReason = 'Verified builder receipt enrichment is unavailable; campaign and referral analytics remain available.';
    receiptMetricsAvailable = false;
    dashboard = await loadDashboard(false);
  }
  const [campaigns, kolOverview, creators] = dashboard;
  const reportingWindow = campaigns.window;
  const metricCatalog = {
    clickRequests: { definition: 'Redirect requests recorded per UTC day; repeat visits and bots can be included.', source: 'kol_link_click_daily', verificationStatus: 'request_count_not_unique_people', window: reportingWindow, freshness: { asOf: new Date().toISOString(), status: 'database_query' } },
    rewardsJoins: { definition: 'Wallets with an eligible immutable KOL first-touch attribution and Rewards account.', source: 'kol_attributions + rewards_accounts', verificationStatus: 'database_attribution_record', window: reportingWindow, freshness: { asOf: new Date().toISOString(), status: 'database_query' } },
    authenticatedAccounts: { definition: 'New authenticated PerpsX accounts with an eligible signed KOL first-touch link, recorded on first account creation after this metric was introduced.', source: 'kol_registrations', verificationStatus: 'first_party_account_registration', reason: 'Does not count Polymarket account creation and has no historical backfill.', window: reportingWindow, freshness: { status: 'queried' } },
    betaAdmissions: { definition: 'Unique users admitted by a KOL backup-code redemption or a recorded eligible KOL-link entitlement grant.', source: 'beta_redemptions + kol_registrations.beta_admitted_at', verificationStatus: 'database_admission_record; link-grant coverage starts with the admission-marker rollout and is not historically backfilled', window: reportingWindow, freshness: { asOf: new Date().toISOString(), status: 'database_query' } },
    browserReportedOrders: { definition: 'Client-reported order events; not exchange-verified executions.', source: 'activity_events:browser_reported', verificationStatus: 'unverified', window: reportingWindow, freshness: { asOf: new Date().toISOString(), status: 'database_query' } },
    browserReportedFills: { definition: 'Client-reported fill events; not exchange-verified executions.', source: 'activity_events:browser_reported', verificationStatus: 'unverified', window: reportingWindow, freshness: { asOf: new Date().toISOString(), status: 'database_query' } },
    browserReportedVolume: { definition: 'Client-reported notional; not an authoritative financial total.', source: 'activity_events:browser_reported', verificationStatus: 'unverified', window: reportingWindow, freshness: { asOf: new Date().toISOString(), status: 'database_query' } },
    builderReceiptFills: { definition: 'Deduplicated matched Polymarket builder earning receipts only.', source: receiptMetricsAvailable ? 'perps_builder_earnings' : null, verificationStatus: receiptMetricsAvailable ? 'polymarket_builder_attributed_only' : 'unavailable', window: reportingWindow, coverageFrom: mappingHealth.receiptCoverageFrom, freshness: { asOf: mappingHealth.syncedAt, status: receiptMetricsAvailable ? 'fresh' : 'stale_or_unavailable' } },
    builderReceiptNotional: { definition: 'Sum of notional on deduplicated matched Polymarket builder earning receipts only.', source: receiptMetricsAvailable ? 'perps_builder_earnings' : null, verificationStatus: receiptMetricsAvailable ? 'polymarket_builder_attributed_only' : 'unavailable', window: reportingWindow, coverageFrom: mappingHealth.receiptCoverageFrom, freshness: { asOf: mappingHealth.syncedAt, status: receiptMetricsAvailable ? 'fresh' : 'stale_or_unavailable' } },
    deposits: { definition: 'Confirmed funding for referred accounts.', source: null, verificationStatus: 'unavailable', reason: 'No supported campaign-linked, account-wide settlement source is configured.', window: reportingWindow, freshness: { status: 'unavailable' } },
    withdrawals: { definition: 'Confirmed withdrawals for referred accounts.', source: null, verificationStatus: 'unavailable', reason: 'No supported campaign-linked, account-wide settlement source is configured.', window: reportingWindow, freshness: { status: 'unavailable' } },
  };
  return NextResponse.json({ available: true, trackingReady: kolAttributionReady(), metricCatalog,
    receiptMetrics: { available: receiptMetricsAvailable, syncedAt: mappingHealth.syncedAt, coverageFrom: mappingHealth.receiptCoverageFrom,
      reason: receiptMetricsAvailable ? null : receiptMetricsFailureReason ?? analytics?.receiptUnavailableReason ?? mappingHealth.reason },
    ...campaigns, kolOverview, creators }, { headers: noStore });
  } catch (error) {
    const cause = error as { name?: unknown; code?: unknown };
    console.error('[admin kol analytics]', {
      stage,
      errorName: typeof cause?.name === 'string' ? cause.name : 'UnknownError',
      sqlState: typeof cause?.code === 'string' && /^[0-9A-Z]{5}$/.test(cause.code) ? cause.code : undefined,
    });
    return NextResponse.json({ error: 'kol_analytics_temporarily_unavailable', stage }, { status: 503, headers: noStore });
  }
}

export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    const db = await rewardsDb();
    const result = await createKolCampaign(db, await readJson(req) as unknown as KolCreateInput, gate.address);
    await audit(db, gate.address, 'kol_campaign_created', { ...result });
    return NextResponse.json(result, { status: 201, headers: noStore });
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    if ((e as { code?: string })?.code === '23505') return NextResponse.json({ error: 'slug_or_code_in_use' }, { status: 409, headers: noStore });
    console.error('[admin kol create]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'internal' }, { status: 500, headers: noStore });
  }
}
