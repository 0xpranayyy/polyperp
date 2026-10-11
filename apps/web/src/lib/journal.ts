import type { Fill } from '@polyperp/shared';
import { notifyPrefsChanged } from '@/lib/cloud-sync';

/**
 * Trade journal: closed trades from the venue's fills, the trader's own notes
 * and tags, and performance statistics. Figures come straight from Polymarket's
 * realized PnL and fees; nothing is estimated.
 */
export interface ClosedTrade {
  id: string;
  marketId: string;
  /** Side of the closing fill: a sell closes a long. */
  closedSide: 'long' | 'short';
  /** Exit price of the closing fill. */
  price: number;
  /** Average entry price of the position that was closed; null when the venue did not report it. */
  entryPrice: number | null;
  size: number;
  timestamp: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  isLiquidation: boolean;
}

export interface JournalEntry { note: string; tags: string[]; updatedAt: number }
export type Journal = Record<string, JournalEntry>;

/** A fill closes (part of) a position when it trades against the existing side. */
export function closedTrades(fills: Fill[]): ClosedTrade[] {
  const out: ClosedTrade[] = [];
  for (const f of fills) {
    if (f.pnl == null) continue;
    const prev = f.previousSize;
    const reduces = prev != null ? (prev > 0 && f.side === 'sell') || (prev < 0 && f.side === 'buy') : f.pnl !== 0;
    if (!reduces) continue;
    const fees = f.totalFee ?? f.fee ?? 0;
    out.push({
      id: f.id,
      marketId: f.marketId,
      closedSide: f.side === 'sell' ? 'long' : 'short',
      price: f.price,
      entryPrice: f.previousEntryPrice && f.previousEntryPrice > 0 ? f.previousEntryPrice : null,
      size: f.size,
      timestamp: new Date(f.timestamp).getTime(),
      grossPnl: f.pnl,
      fees,
      netPnl: f.pnl - fees,
      isLiquidation: !!f.isLiquidation,
    });
  }
  return out.sort((a, b) => b.timestamp - a.timestamp);
}

export interface Bucket { key: string; trades: number; wins: number; net: number; winRate: number | null }

export interface JournalStats {
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  net: number;
  avgWin: number | null;
  avgLoss: number | null;
  /** Gross wins / gross losses; null without losses. */
  profitFactor: number | null;
  expectancy: number | null;
  best: ClosedTrade | null;
  worst: ClosedTrade | null;
  byMarket: Bucket[];
  byTag: Bucket[];
}

function bucket(map: Map<string, Bucket>, key: string, net: number) {
  const b = map.get(key) ?? { key, trades: 0, wins: 0, net: 0, winRate: null };
  b.trades += 1;
  if (net > 0) b.wins += 1;
  b.net += net;
  b.winRate = b.wins / b.trades;
  map.set(key, b);
}

export function journalStats(trades: ClosedTrade[], journal: Journal = {}): JournalStats {
  const wins = trades.filter((t) => t.netPnl > 0);
  const losses = trades.filter((t) => t.netPnl < 0);
  const sum = (xs: ClosedTrade[]) => xs.reduce((s, t) => s + t.netPnl, 0);
  const grossWin = sum(wins);
  const grossLoss = -sum(losses);
  const markets = new Map<string, Bucket>();
  const tags = new Map<string, Bucket>();
  for (const t of trades) {
    bucket(markets, t.marketId, t.netPnl);
    for (const tag of journal[t.id]?.tags ?? []) bucket(tags, tag, t.netPnl);
  }
  const byNet = (a: Bucket, b: Bucket) => b.net - a.net;
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: wins.length + losses.length ? wins.length / (wins.length + losses.length) : null,
    net: sum(trades),
    avgWin: wins.length ? grossWin / wins.length : null,
    avgLoss: losses.length ? -grossLoss / losses.length : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    expectancy: trades.length ? sum(trades) / trades.length : null,
    best: trades.reduce<ClosedTrade | null>((b, t) => (!b || t.netPnl > b.netPnl ? t : b), null),
    worst: trades.reduce<ClosedTrade | null>((w, t) => (!w || t.netPnl < w.netPnl ? t : w), null),
    byMarket: [...markets.values()].sort(byNet),
    byTag: [...tags.values()].sort(byNet),
  };
}

/** Lower-case, trimmed, de-duplicated tags; at most 8, each up to 24 characters. */
export function parseTags(input: string): string[] {
  const seen = new Set<string>();
  for (const raw of input.split(/[,#\n]/)) {
    const t = raw.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 24);
    if (t) seen.add(t);
    if (seen.size >= 8) break;
  }
  return [...seen];
}

const KEY = 'px_journal';
const MAX_ENTRIES = 2000;

export function loadJournal(): Journal {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Journal; } catch { return {}; }
}

export function saveJournalEntry(journal: Journal, id: string, entry: Omit<JournalEntry, 'updatedAt'>): Journal {
  const next: Journal = { ...journal };
  if (!entry.note.trim() && entry.tags.length === 0) delete next[id];
  else next[id] = { note: entry.note.slice(0, 1000), tags: entry.tags, updatedAt: Date.now() };
  // Keep the newest entries if the journal grows past the cap.
  const ids = Object.keys(next);
  if (ids.length > MAX_ENTRIES) {
    ids.sort((a, b) => next[a].updatedAt - next[b].updatedAt).slice(0, ids.length - MAX_ENTRIES).forEach((k) => delete next[k]);
  }
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  notifyPrefsChanged('journal');
  return next;
}
