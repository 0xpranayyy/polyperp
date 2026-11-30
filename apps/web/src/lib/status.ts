/**
 * Status page model, shared by the server and the page. Pure functions only.
 *
 * A component's state combines three sources, worst wins:
 *   1. the latest recorded automated check (hourly; stale after 15 minutes),
 *   2. PerpsX's own pause switches (a deliberate pause is shown as paused),
 *   3. open incidents the team posts from /admin.
 */

export type CheckStatus = 'ok' | 'degraded' | 'down';
export type ComponentState = 'operational' | 'degraded' | 'paused' | 'maintenance' | 'outage' | 'unknown';
export type OverallState = 'operational' | 'degraded' | 'maintenance' | 'partial_outage' | 'major_outage' | 'unknown';
export type IncidentImpact = 'minor' | 'major' | 'maintenance';
export type IncidentStatus = 'investigating' | 'identified' | 'monitoring' | 'resolved' | 'scheduled';

export const INCIDENT_STATUSES: IncidentStatus[] = ['investigating', 'identified', 'monitoring', 'resolved', 'scheduled'];
export const INCIDENT_IMPACTS: IncidentImpact[] = ['minor', 'major', 'maintenance'];

/** Components shown publicly, keyed like the health checks in lib/server/admin/health.ts. */
export const STATUS_COMPONENTS = [
  { key: 'perps', name: 'Trading', description: 'Polymarket Perps markets, prices and orders' },
  { key: 'relayer', name: 'Wallet setup and gasless funding', description: 'Polymarket relayer' },
  { key: 'rpc', name: 'Polygon network', description: 'Deposits and withdrawals on Polygon' },
  { key: 'db', name: 'Accounts, rewards and alerts', description: 'PerpsX database' },
] as const;
export type ComponentKey = (typeof STATUS_COMPONENTS)[number]['key'];
export const isComponentKey = (k: string): k is ComponentKey => STATUS_COMPONENTS.some((c) => c.key === k);

/** A result older than this is not trusted as "now". */
export const STALE_MS = 15 * 60_000;
export const HISTORY_DAYS = 90;

export interface LatestCheck { status: CheckStatus; checkedAt: number; since: number; latencyMs: number | null }
export interface DailyCount { day: string; ok: number; degraded: number; down: number }
export interface IncidentLike { impact: IncidentImpact; status: IncidentStatus; components: string[] }

const RANK: Record<ComponentState, number> = { operational: 0, unknown: 1, degraded: 2, maintenance: 3, paused: 4, outage: 5 };
const worst = (a: ComponentState, b: ComponentState) => (RANK[b] > RANK[a] ? b : a);

export function componentState(
  key: string,
  latest: LatestCheck | undefined,
  opts: { now: number; tradingPaused?: boolean; walletSetupPaused?: boolean; incidents?: IncidentLike[] },
): ComponentState {
  let state: ComponentState = !latest || opts.now - latest.checkedAt > STALE_MS ? 'unknown'
    : latest.status === 'down' ? 'outage'
    : latest.status === 'degraded' ? 'degraded'
    : 'operational';
  if ((key === 'perps' && opts.tradingPaused) || (key === 'relayer' && opts.walletSetupPaused)) state = worst(state, 'paused');
  for (const i of opts.incidents ?? []) {
    if (i.status === 'resolved' || i.status === 'scheduled' || !i.components.includes(key)) continue;
    state = worst(state, i.impact === 'major' ? 'outage' : i.impact === 'maintenance' ? 'maintenance' : 'degraded');
  }
  return state;
}

export function overallState(states: Record<string, ComponentState>): OverallState {
  const values = Object.values(states);
  if (values.length === 0 || values.every((s) => s === 'unknown')) return 'unknown';
  if (states.perps === 'outage') return 'major_outage';
  if (values.includes('outage') || values.includes('paused')) return 'partial_outage';
  if (values.includes('maintenance')) return 'maintenance';
  if (values.includes('degraded')) return 'degraded';
  return 'operational';
}

export const OVERALL_COPY: Record<OverallState, string> = {
  operational: 'All systems operational',
  degraded: 'Some systems are slow',
  maintenance: 'Scheduled maintenance in progress',
  partial_outage: 'Partial outage',
  major_outage: 'Trading is unavailable',
  unknown: 'Status checks are not reporting yet',
};

export const STATE_COPY: Record<ComponentState, string> = {
  operational: 'Operational',
  degraded: 'Slow',
  paused: 'Paused by PerpsX',
  maintenance: 'Maintenance',
  outage: 'Outage',
  unknown: 'No recent data',
};

/** UTC calendar day, "YYYY-MM-DD". */
export const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * One bar per day, oldest first. Slow counts as up; a day with no checks is
 * null (shown as no data), never as 100%.
 */
export function dailyUptime(rows: DailyCount[], now: number, days = HISTORY_DAYS): { day: string; pct: number | null; down: number; total: number }[] {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = dayKey(now - i * 86_400_000);
    const r = byDay.get(day);
    const total = r ? r.ok + r.degraded + r.down : 0;
    out.push({ day, pct: total ? ((r!.ok + r!.degraded) / total) * 100 : null, down: r?.down ?? 0, total });
  }
  return out;
}

/** Share of checks that were up over the window, or null with no data. */
export function uptimePercent(rows: DailyCount[]): number | null {
  const up = rows.reduce((s, r) => s + r.ok + r.degraded, 0);
  const total = rows.reduce((s, r) => s + r.ok + r.degraded + r.down, 0);
  return total ? (up / total) * 100 : null;
}

export function formatUptime(pct: number | null): string {
  if (pct == null) return 'No data';
  if (pct >= 99.995) return '100%';
  return `${(Math.floor(pct * 100) / 100).toFixed(2)}%`;
}
