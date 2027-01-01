'use client';

/**
 * Reports what happens on PerpsX to /api/activity for the team dashboard.
 * Best-effort reporting: batched every few seconds and retained in memory until
 * the API acknowledges it. A reporting problem can never affect trading.
 * Only event types, markets, sizes and the wallet address are sent.
 */
export type ActivityEventType =
  | 'wallet_connected' | 'session_opened' | 'session_renewed' | 'session_failed'
  | 'invite_created' | 'invite_redeemed' | 'access_granted' | 'access_revoked'
  | 'order_placed' | 'order_failed' | 'order_filled' | 'order_cancelled'
  | 'position_opened' | 'position_updated' | 'position_closed'
  | 'deposit_started' | 'deposit' | 'deposit_failed' | 'withdrawal_started' | 'withdrawal' | 'withdrawal_failed'
  | 'reward_earned' | 'referral_joined' | 'integration_health';

export interface ActivityEvent {
  type: ActivityEventType;
  /** Stable across retries of this report; never a Polymarket trade identifier. */
  eventId?: string;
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
const MAX_RETRY_MS = 60_000;
const BATCH = 25;
const queue = new Map<string, (ActivityEvent & { at: number })[]>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;
let flushInFlight = false;
let retryMs = FLUSH_MS;

const ANON = 'anon';
const finite = (n: number | undefined) => (n != null && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined);

async function post(body: unknown): Promise<boolean> {
  try {
    const response = await fetch('/api/activity', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch { return false; /* reporting must never break the app */ }
}

function scheduleFlush(delay: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void flushActivity(); }, delay);
}

function removeAcknowledged(key: string, sent: ActivityEvent[]) {
  const current = queue.get(key);
  if (!current) return;
  const acknowledged = new Set(sent.map((event) => event.eventId));
  const remaining = current.filter((event) => !acknowledged.has(event.eventId));
  if (remaining.length) queue.set(key, remaining);
  else queue.delete(key);
}

export async function flushActivity(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  if (flushInFlight) return;
  flushInFlight = true;
  let failed = false;
  try {
    for (const [key, events] of [...queue.entries()]) {
      for (let i = 0; i < events.length; i += BATCH) {
        const batch = events.slice(i, i + BATCH);
        const accepted = await post({ address: key === ANON ? null : key, events: batch });
        if (accepted) removeAcknowledged(key, batch);
        else failed = true;
      }
    }
  } finally {
    flushInFlight = false;
  }
  if (failed) {
    scheduleFlush(retryMs);
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  } else {
    retryMs = FLUSH_MS;
    // Events may have been queued while the previous request was in flight.
    if (queue.size) scheduleFlush(0);
  }
}

export function trackActivity(address: string | null | undefined, event: ActivityEvent) {
  if (typeof window === 'undefined') return;
  try {
    const key = address && /^0x[0-9a-fA-F]{40}$/.test(address) ? address.toLowerCase() : ANON;
    const list = queue.get(key) ?? [];
    list.push({ ...event, eventId: event.eventId ?? crypto.randomUUID(), notionalUsd: finite(event.notionalUsd), at: event.at ?? Date.now() });
    queue.set(key, list);
    if (!listening) {
      listening = true;
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushActivity(); });
      window.addEventListener('pagehide', () => flushActivity());
    }
    timer ??= setTimeout(flushActivity, FLUSH_MS);
  } catch { /* ignore */ }
}

// Keep the client ID, venue ID and intended decimal rate together for offline reconciliation.
export function placedRef(clientId: string | undefined, orderId: unknown, rate?: number) {
  const ref = `op:${clientId}`;
  if (!/^\d{1,24}$/.test(String(orderId)) || !rate || rate <= 0 || rate > 0.001) return ref;
  const linked = `${ref}:${orderId}:${rate.toFixed(12)}`;
  return linked.length <= 120 ? linked : ref;
}

const reportedFills = new Set<string>();
const DAY_MS = 24 * 3_600_000;
const positionSnapshots = new Map<string, Map<string, string>>();

/** Fills seen by any path (live stream or a refresh), each reported once per page load. */
export function trackFills<F extends { id: string; orderId?: string; isSettlement?: boolean; isLiquidation?: boolean; side: string; price: number; size: number; timestamp: string }>(address: string | null | undefined, fills: F[], symbolOf: (f: F) => string | undefined) {
  const now = Date.now();
  for (const f of fills) {
    const ref = `fill:${f.id}:${f.side}`;
    const at = Date.parse(f.timestamp);
    const key = `${address}:${ref}`;
    if (reportedFills.has(key) || !Number.isFinite(at) || now - at > DAY_MS) continue;
    reportedFills.add(key);
    const reason = !f.isSettlement && !f.isLiquidation && f.orderId && /^\d{1,24}$/.test(f.orderId) ? `oid_${f.orderId}` : undefined;
    trackActivity(address, { type: 'order_filled', ref, reason, market: symbolOf(f), side: f.side, notionalUsd: f.price * f.size, at });
  }
}

/** Reports observed account snapshot changes; these are browser telemetry, not venue receipts. */
export function trackPositionChanges(address: string | null | undefined, positions: {
  id: string; symbol: string; side: string; size: number; positionValue?: number;
}[]) {
  const wallet = address?.toLowerCase();
  if (!wallet || !/^0x[0-9a-f]{40}$/.test(wallet)) return;
  const next = new Map(positions.map((p) => [p.id, `${p.size.toFixed(8)}:${(p.positionValue ?? 0).toFixed(2)}`]));
  const previous = positionSnapshots.get(wallet);
  positionSnapshots.set(wallet, next);
  if (!previous) return; // Initial hydration is a baseline, not a user action.
  const bucket = Math.floor(Date.now() / 10_000);
  for (const p of positions) {
    const signature = next.get(p.id)!;
    const old = previous.get(p.id);
    if (old === signature) continue;
    const type = old == null ? 'position_opened' : 'position_updated';
    trackActivity(wallet, { type, ref: `position:${type}:${p.id}:${signature}:${bucket}`, market: p.symbol, side: p.side, notionalUsd: p.positionValue });
  }
  for (const [id, signature] of previous) {
    if (next.has(id)) continue;
    trackActivity(wallet, { type: 'position_closed', ref: `position:position_closed:${id}:${signature}:${bucket}` });
  }
}

/** One anonymous page view: no address, cookie or identifier. */
export function trackPageView() {
  if (typeof window === 'undefined') return;
  void post({ pageView: true });
}

/** A short, stable reason code from an error. */
export function reasonOf(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code) return code.toLowerCase();
  return 'unknown';
}

// Reuse already-fetched account history. Evidence is a browser report, never a receipt.
const reportedEvidence = new Set<string>();
export function reportOrderEvidence(wallet: string, orderId: unknown, clientId?: string,
  builder?: { address: string; feeRate: string }, tradeId?: unknown) {
  try {
    if (!/^0x[0-9a-f]{40}$/i.test(wallet) || !/^\d{1,24}$/.test(String(orderId))) return;
    const report = (ref: string) => {
      const key = wallet + ':' + ref;
      if (reportedEvidence.has(key)) return;
      if (reportedEvidence.size >= 4000) reportedEvidence.clear();
      reportedEvidence.add(key);
      trackActivity(wallet, { type: 'integration_health', ref });
    };
    if (clientId && /^[a-f0-9]{32}$/i.test(clientId)) report(`history:${orderId}:${clientId}`);
    if (builder && /^0x[0-9a-f]{40}$/i.test(builder.address) && /^\d{1,24}$/.test(String(tradeId))
        && Number(builder.feeRate) >= 0 && Number(builder.feeRate) <= 0.001) {
      report(`tag:${orderId}:${tradeId}:${builder.address.toLowerCase()}:${Number(builder.feeRate).toFixed(12)}`);
    }
  } catch { /* Analytics must never interrupt account refresh. */ }
}
