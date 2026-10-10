/**
 * Which synced price alerts should be emailed now. Pure, so the cron route
 * stays thin and this is testable.
 */
export interface SyncedAlert {
  id: string;
  marketId: string;
  symbol: string;
  price: number;
  direction: 'above' | 'below';
  createdAt: number;
  triggeredAt: number | null;
}

/** An alert the browser already fired is still emailed if that was recent. */
export const RECENT_TRIGGER_MS = 6 * 60 * 60 * 1000;

export function parseSyncedAlerts(value: unknown): SyncedAlert[] {
  if (!Array.isArray(value)) return [];
  return value.filter((a): a is SyncedAlert =>
    !!a && typeof a === 'object' && typeof a.id === 'string' && typeof a.marketId === 'string'
    && typeof a.price === 'number' && (a.direction === 'above' || a.direction === 'below'));
}

export function dueAlerts(alerts: SyncedAlert[], marks: Map<string, number>, now = Date.now()): { alert: SyncedAlert; mark: number }[] {
  const out: { alert: SyncedAlert; mark: number }[] = [];
  for (const a of alerts) {
    const mark = marks.get(a.marketId);
    if (!(mark && mark > 0)) continue;
    const hit = a.direction === 'above' ? mark >= a.price : mark <= a.price;
    const recentlyFired = a.triggeredAt != null && now - a.triggeredAt <= RECENT_TRIGGER_MS;
    if ((a.triggeredAt == null && hit) || recentlyFired) out.push({ alert: a, mark });
  }
  return out;
}
