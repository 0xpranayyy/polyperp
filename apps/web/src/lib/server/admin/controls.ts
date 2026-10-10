import 'server-only';
import type { Db } from '../rewards/db';

/**
 * Operator controls: write the pause switches to Vercel Edge Config through
 * Vercel's API, and keep an audit trail. Needs VERCEL_API_TOKEN (a token with
 * access to the project's team) and EDGE_CONFIG; VERCEL_TEAM_ID when the
 * store belongs to a team.
 */
export interface ControlChange { tradingPaused?: boolean; walletSetupPaused?: boolean; notice?: string | null }

export function controlsConfigured(): boolean {
  return !!process.env.VERCEL_API_TOKEN?.trim() && !!edgeConfigId();
}

export function edgeConfigId(): string | null {
  try {
    const id = new URL(process.env.EDGE_CONFIG ?? '').pathname.replace(/^\//, '');
    return id || null;
  } catch { return null; }
}

/** Validate an operator request; returns the Edge Config item upserts. */
export function toEdgeItems(change: ControlChange): { operation: 'upsert'; key: string; value: boolean | string }[] {
  const items: { operation: 'upsert'; key: string; value: boolean | string }[] = [];
  if (typeof change.tradingPaused === 'boolean') items.push({ operation: 'upsert', key: 'opsPauseTrading', value: change.tradingPaused });
  if (typeof change.walletSetupPaused === 'boolean') items.push({ operation: 'upsert', key: 'opsPauseWalletSetup', value: change.walletSetupPaused });
  if (change.notice !== undefined) items.push({ operation: 'upsert', key: 'opsNotice', value: (change.notice ?? '').trim().slice(0, 280) });
  return items;
}

export async function writeEdgeItems(items: ReturnType<typeof toEdgeItems>): Promise<void> {
  const id = edgeConfigId();
  const team = process.env.VERCEL_TEAM_ID?.trim();
  const res = await fetch(`https://api.vercel.com/v1/edge-config/${id}/items${team ? `?teamId=${encodeURIComponent(team)}` : ''}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${process.env.VERCEL_API_TOKEN!.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Vercel API ${res.status}`);
}

export async function audit(db: Db, address: string, action: string, detail: Record<string, unknown>): Promise<void> {
  await db.query('insert into admin_audit (address, action, detail) values ($1, $2, $3::jsonb)', [address, action, JSON.stringify(detail)]);
}

export async function auditLog(db: Db, limit = 100): Promise<{ at: string; address: string; action: string; detail: Record<string, unknown> }[]> {
  const rows = await db.query<{ at: string | Date; address: string; action: string; detail: unknown }>(
    'select at, address, action, detail from admin_audit order by id desc limit $1', [limit]);
  return rows.map((r) => ({
    at: new Date(r.at).toISOString(), address: r.address, action: r.action,
    detail: (typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail) as Record<string, unknown>,
  }));
}
