'use client';

/**
 * Reports what happens on PerpsX to /api/activity for the team dashboard.
 * Fire and forget: batched every few seconds, flushed when the tab is hidden,
 * and never throws, so a reporting problem can never affect trading.
 * Only event types, markets, sizes and the wallet address are sent.
 */
export type ActivityEventType =
  | 'wallet_connected' | 'order_placed' | 'order_failed' | 'order_filled'
  | 'order_cancelled' | 'position_closed' | 'deposit' | 'withdrawal';

export interface ActivityEvent {
  type: ActivityEventType;
  /** Stable id for this happening, so a repeated report is counted once. */
  ref?: string;
  market?: string;
  side?: string;
  notionalUsd?: number;
  reason?: string;
  /** When it happened (ms). Defaults to now; the server accepts the last 24 hours. */
  at?: number;
}

const FLUSH_MS = 4_000;
const BATCH = 25;
const queue = new Map<string, (ActivityEvent & { at: number })[]>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

const ANON = 'anon';
const finite = (n: number | undefined) => (n != null && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined);

function post(body: unknown) {
  try {
    void fetch('/api/activity', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => undefined);
  } catch { /* reporting must never break the app */ }
}

export function flushActivity() {
  if (timer) { clearTimeout(timer); timer = null; }
  for (const [key, events] of queue) {
    for (let i = 0; i < events.length; i += BATCH) {
      post({ address: key === ANON ? null : key, events: events.slice(i, i + BATCH) });
    }
  }
  queue.clear();
}

export function trackActivity(address: string | null | undefined, event: ActivityEvent) {
  if (typeof window === 'undefined') return;
  try {
    const key = address && /^0x[0-9a-fA-F]{40}$/.test(address) ? address.toLowerCase() : ANON;
    const list = queue.get(key) ?? [];
    list.push({ ...event, notionalUsd: finite(event.notionalUsd), at: event.at ?? Date.now() });
    queue.set(key, list);
    if (!listening) {
      listening = true;
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushActivity(); });
      window.addEventListener('pagehide', () => flushActivity());
    }
    timer ??= setTimeout(flushActivity, FLUSH_MS);
  } catch { /* ignore */ }
}

const reportedFills = new Set<string>();
const DAY_MS = 24 * 3_600_000;

/** Fills seen by any path (live stream or a refresh), each reported once per page load. */
export function trackFills<F extends { id: string; side: string; price: number; size: number; timestamp: string }>(address: string | null | undefined, fills: F[], symbolOf: (f: F) => string | undefined) {
  const now = Date.now();
  for (const f of fills) {
    const ref = `fill:${f.id}:${f.side}`;
    const at = Date.parse(f.timestamp);
    if (reportedFills.has(ref) || !Number.isFinite(at) || now - at > DAY_MS) continue;
    reportedFills.add(ref);
    trackActivity(address, { type: 'order_filled', ref, market: symbolOf(f), side: f.side, notionalUsd: f.price * f.size, at });
  }
}

/** One anonymous page view: no address, cookie or identifier. */
export function trackPageView() {
  if (typeof window === 'undefined') return;
  post({ pageView: true });
}

/** A short, stable reason code from an error. */
export function reasonOf(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code) return code.toLowerCase();
  return 'unknown';
}
