import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit, controlsConfigured, toEdgeItems, writeEdgeItems } from '@/lib/server/admin/controls';
import { recordEvent } from '@/lib/server/admin/events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Change the pause switches or the site notice (operators only). Requires a
 * reason, writes Vercel Edge Config, and records who did what. The audit
 * entry is written before the change so a change is never unrecorded.
 */
export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  if (!controlsConfigured()) return NextResponse.json({ error: 'controls_not_configured' }, { status: 409, headers: noStore });
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ error: 'audit_log_unavailable' }, { status: 409, headers: noStore });

  let body: { change?: unknown; reason?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'invalid_json' }, { status: 400, headers: noStore }); }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 5) return NextResponse.json({ error: 'reason_required' }, { status: 400, headers: noStore });
  const items = toEdgeItems((body.change ?? {}) as Parameters<typeof toEdgeItems>[0]);
  if (items.length === 0) return NextResponse.json({ error: 'nothing_to_change' }, { status: 400, headers: noStore });

  const db = await rewardsDb();
  await audit(db, gate.address, 'controls_change', { items, reason: reason.slice(0, 500), status: 'requested' });
  try {
    await writeEdgeItems(items);
  } catch (e) {
    await audit(db, gate.address, 'controls_change_failed', { items, error: e instanceof Error ? e.message : 'failed' });
    return NextResponse.json({ error: 'edge_config_write_failed' }, { status: 502, headers: noStore });
  }
  await audit(db, gate.address, 'controls_change_applied', { items });
  recordEvent('admin_control');
  return NextResponse.json({ ok: true, applied: items }, { headers: noStore });
}
