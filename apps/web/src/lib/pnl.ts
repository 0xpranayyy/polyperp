/**
 * Realized PnL history (Perps `GET /v1/account/pnl`): each point is the PnL
 * realized inside its interval bucket, not a running total, and buckets with
 * nothing realized are omitted (sparse series).
 */
export interface PnlPoint { timestamp: number; pnl: number }

export type PnlRange = '7d' | '30d' | '90d' | '1y';
export type PnlInterval = '1h' | '4h' | '1d' | '1w';

/** Bucket size per range: fine enough to read, coarse enough to stay well under the 1000-bucket page. */
export const PNL_RANGES: { id: PnlRange; label: string; days: number; interval: PnlInterval; bucketLabel: string }[] = [
  { id: '7d', label: '7D', days: 7, interval: '4h', bucketLabel: '4-hour' },
  { id: '30d', label: '30D', days: 30, interval: '1d', bucketLabel: 'daily' },
  { id: '90d', label: '90D', days: 90, interval: '1d', bucketLabel: 'daily' },
  { id: '1y', label: '1Y', days: 365, interval: '1w', bucketLabel: 'weekly' },
];

export interface PnlSummary {
  total: number;
  best: PnlPoint | null;
  worst: PnlPoint | null;
  winning: number;
  losing: number;
  /** Share of buckets with a realized gain, among buckets with any realized PnL. */
  winRate: number | null;
  /** Running total, oldest first. */
  cumulative: { timestamp: number; value: number }[];
}

export function parsePnlPoints(raw: { timestamp: number | string; pnl: string | number }[]): PnlPoint[] {
  const out: PnlPoint[] = [];
  for (const r of raw) {
    const t = Number(r.timestamp);
    const p = typeof r.pnl === 'number' ? r.pnl : parseFloat(r.pnl);
    if (Number.isFinite(t) && Number.isFinite(p)) out.push({ timestamp: t, pnl: p });
  }
  // De-duplicate by timestamp (pages can only advance, but be safe) and sort oldest first.
  const byTs = new Map(out.map((p) => [p.timestamp, p]));
  return [...byTs.values()].sort((a, b) => a.timestamp - b.timestamp);
}

export function summarizePnl(points: PnlPoint[]): PnlSummary {
  let total = 0;
  let best: PnlPoint | null = null;
  let worst: PnlPoint | null = null;
  let winning = 0;
  let losing = 0;
  const cumulative: PnlSummary['cumulative'] = [];
  for (const p of points) {
    total += p.pnl;
    cumulative.push({ timestamp: p.timestamp, value: total });
    if (p.pnl > 0) winning += 1;
    if (p.pnl < 0) losing += 1;
    if (p.pnl > 0 && (!best || p.pnl > best.pnl)) best = p;
    if (p.pnl < 0 && (!worst || p.pnl < worst.pnl)) worst = p;
  }
  const decided = winning + losing;
  return { total, best, worst, winning, losing, winRate: decided ? winning / decided : null, cumulative };
}
