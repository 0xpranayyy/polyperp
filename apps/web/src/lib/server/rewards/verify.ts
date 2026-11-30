import type { AssetClass } from '@polyperp/shared';

/** A fill as reported by the trader's browser. Nothing here is trusted until verified. */
export interface ClaimedFill {
  tradeId: string;
  /** Stable Polymarket builder earning id; present only for server-sourced receipts. */
  receiptId?: string;
  instrumentId: number;
  side: 'buy' | 'sell';
  price: number;
  quantity: number;
  timestamp: number;
  isMaker: boolean;
}

export type VerifyOutcome =
  | { status: 'match' }
  | { status: 'mismatch'; reason: string }
  /** Could not check within this request's budget; the client should retry later. */
  | { status: 'deferred' };

export interface TradeVerifier {
  /** True only when the verifier independently binds each fill to the claimant wallet. */
  ownershipVerified: boolean;
  verify(fills: ClaimedFill[]): Promise<Map<string, VerifyOutcome>>;
  assetClass(instrumentId: number): Promise<AssetClass | null>;
}

export const fillKey = (f: Pick<ClaimedFill, 'tradeId' | 'side'> & Partial<Pick<ClaimedFill, 'receiptId'>>) =>
  f.receiptId ? `receipt:${f.receiptId}` : `${f.tradeId}:${f.side}`;

/** Public trade as returned by `listPerpsTrades`, reduced to what we compare. */
export interface PublicTrade {
  tradeId: string;
  price: number;
  quantity: number;
  timestamp: number;
}

const TIMESTAMP_TOLERANCE_MS = 2_000;

function close(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-9;
}

/**
 * Compare a claimed fill against the public tape entry with the same trade id.
 * The tape has no trader address, so this proves the trade happened at this
 * price and size — not that the claimant was a party to it.
 */
export function compareToTape(fill: ClaimedFill, trade: PublicTrade | undefined): VerifyOutcome {
  if (!trade) return { status: 'mismatch', reason: 'trade_not_found' };
  if (!close(fill.price, trade.price)) return { status: 'mismatch', reason: 'price_mismatch' };
  if (!close(Math.abs(fill.quantity), Math.abs(trade.quantity))) return { status: 'mismatch', reason: 'quantity_mismatch' };
  if (Math.abs(fill.timestamp - trade.timestamp) > TIMESTAMP_TOLERANCE_MS) return { status: 'mismatch', reason: 'timestamp_mismatch' };
  return { status: 'match' };
}

/** Fetches public trades for one instrument in a time window. `complete` is false if the window was truncated. */
export type TapeFetcher = (instrumentId: number, start: number, end: number) => Promise<{ trades: PublicTrade[]; complete: boolean }>;

const CLUSTER_SPAN_MS = 30_000;
/** Public API calls one ingest request may make; leftovers are deferred, not rejected. */
const MAX_WINDOWS_PER_REQUEST = 12;

/**
 * Group fills into short per-instrument windows so one tape query covers
 * several fills, then compare each fill to the tape.
 */
export async function verifyAgainstTape(fills: ClaimedFill[], fetchTape: TapeFetcher): Promise<Map<string, VerifyOutcome>> {
  const out = new Map<string, VerifyOutcome>();
  const byInstrument = new Map<number, ClaimedFill[]>();
  for (const f of fills) {
    const list = byInstrument.get(f.instrumentId) ?? [];
    list.push(f);
    byInstrument.set(f.instrumentId, list);
  }

  const windows: { instrumentId: number; fills: ClaimedFill[] }[] = [];
  for (const [instrumentId, list] of byInstrument) {
    list.sort((a, b) => a.timestamp - b.timestamp);
    let cur: ClaimedFill[] = [];
    for (const f of list) {
      if (cur.length && f.timestamp - cur[0].timestamp > CLUSTER_SPAN_MS) {
        windows.push({ instrumentId, fills: cur });
        cur = [];
      }
      cur.push(f);
    }
    if (cur.length) windows.push({ instrumentId, fills: cur });
  }

  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (i >= MAX_WINDOWS_PER_REQUEST) {
      for (const f of w.fills) out.set(fillKey(f), { status: 'deferred' });
      continue;
    }
    const start = w.fills[0].timestamp - TIMESTAMP_TOLERANCE_MS;
    const end = w.fills[w.fills.length - 1].timestamp + TIMESTAMP_TOLERANCE_MS;
    let tape: { trades: PublicTrade[]; complete: boolean };
    try {
      tape = await fetchTape(w.instrumentId, start, end);
    } catch {
      for (const f of w.fills) out.set(fillKey(f), { status: 'deferred' });
      continue;
    }
    const byId = new Map(tape.trades.map((t) => [t.tradeId, t]));
    for (const f of w.fills) {
      const trade = byId.get(f.tradeId);
      // A missing trade in a truncated window might be on a page we skipped.
      if (!trade && !tape.complete) out.set(fillKey(f), { status: 'deferred' });
      else out.set(fillKey(f), compareToTape(f, trade));
    }
  }
  return out;
}
