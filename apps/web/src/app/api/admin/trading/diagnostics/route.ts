import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { noStore } from '@/lib/server/rewards/http';
import { builderAnalyticsReadDb, rewardsDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  const db = await rewardsDb();
  const [metrics] = await db.query(`
    select count(*) filter (where diagnostic->>'venueCode' = 'builder_ack_unconfirmed')::int as unconfirmed_builder_acks,
      count(*) filter (where diagnostic->>'venueCode' is distinct from 'builder_ack_unconfirmed')::int as failure_reports,
      count(*) filter (where diagnostic->>'submitted' = 'true' and diagnostic->>'venueCode' is distinct from 'builder_ack_unconfirmed')::int as submitted_failure_reports,
      count(*) filter (where diagnostic->>'submitted' = 'false')::int as preflight_failure_reports
    from perps_order_diagnostics where received_at >= now() - interval '24 hours'
  `);
  const [activity] = await db.query(`
    select count(*) filter (where type = 'order_placed')::int as accepted,
      count(*) filter (where type = 'order_placed' and reason = 'partial')::int as observed_partial_orders,
      count(*) filter (where type = 'order_filled')::int as fills
    from activity_events where source = 'browser_reported' and verified
      and at >= now() - interval '24 hours'
  `);
  const receipts = await (async () => {
    const reader = await builderAnalyticsReadDb();
    const [fills] = await reader.query(`select count(*)::int as attributed_fills from perps_builder_earnings
      where occurred_at >= now() - interval '24 hours'`);
    const [state] = await reader.query(`select configured, ws_connected, last_rest_sync_at,
      as_of_sequence, latest_receipt_sequence, last_error is not null as has_error
      from perps_builder_ingestion_state where singleton = true`);
    return { ...fills, state };
  })().catch(() => ({ attributed_fills: null, state: null }));
  const recent = await db.query(`select received_at, diagnostic from perps_order_diagnostics
    order by received_at desc limit 100`);
  return NextResponse.json({ metrics, activity, receipts, recent, unattributedFills: null,
    source: 'Browser reports are best effort and may overlap. Unattributed and partial fills cannot be established from builder receipts alone.' }, { headers: noStore });
}
