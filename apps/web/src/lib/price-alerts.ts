/**
 * Price alerts: one-shot alerts on a market's mark price, kept in this browser
 * and mirrored to other devices when sync is on (lib/cloud-sync.ts).
 */
import { notifyPrefsChanged } from '@/lib/cloud-sync';
export interface PriceAlert {
  id: string;
  marketId: string;
  symbol: string;
  /** Fires when the mark goes at or above (`above`) or at or below (`below`) this price. */
  price: number;
  direction: 'above' | 'below';
  createdAt: number;
  triggeredAt: number | null;
}

const KEY = 'perpsx:price-alerts:v1';
export const MAX_ALERTS = 50;

/** The direction implied by where the target sits relative to the current mark. */
export function directionFor(target: number, mark: number): 'above' | 'below' {
  return target >= mark ? 'above' : 'below';
}

export function isTriggered(alert: PriceAlert, mark: number): boolean {
  if (alert.triggeredAt != null || !(mark > 0)) return false;
  return alert.direction === 'above' ? mark >= alert.price : mark <= alert.price;
}

export function loadAlerts(): PriceAlert[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((a) => a && typeof a.id === 'string' && Number.isFinite(a.price)) : [];
  } catch {
    return [];
  }
}

export function saveAlerts(list: PriceAlert[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_ALERTS))); } catch { /* storage unavailable */ }
  notifyPrefsChanged('alerts');
}

export function newAlert(marketId: string, symbol: string, price: number, mark: number): PriceAlert {
  if (!(price > 0)) throw new Error('Enter a price above zero');
  if (!(mark > 0)) throw new Error('No live price for this market yet');
  let id: string;
  try { id = crypto.randomUUID(); } catch { id = `a-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
  return { id, marketId, symbol, price, direction: directionFor(price, mark), createdAt: Date.now(), triggeredAt: null };
}
