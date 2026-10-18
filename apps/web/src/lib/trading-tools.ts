/**
 * Pure helpers for the terminal's trading tools: order book grouping, lot-safe
 * close sizes, slippage limits for market orders, and chart price lines.
 */
import type { Order, Position } from '@polyperp/shared';

// ---------- Order book grouping ----------

export interface Level { price: number; size: number; orderCount?: number }

/** Decimal places in a step like 0.01 or 25, for exact rounding of grouped prices. */
function decimalsOf(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const s = step.toString();
  if (s.includes('e-')) return Number(s.split('e-')[1]);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

/** Grouping steps offered for a market: its tick, then ×10, ×100, ×1000. */
export function groupingSteps(tickSize: number): number[] {
  if (!(tickSize > 0)) return [];
  const d = decimalsOf(tickSize);
  return [1, 10, 100, 1000].map((m) => Number((tickSize * m).toFixed(Math.max(0, d))));
}

/**
 * Aggregate book levels into price buckets of `step`. Bids round down and asks
 * round up, so a grouped level never shows a better price than is available.
 */
export function groupLevels(levels: Level[], step: number, side: 'bid' | 'ask'): { price: number; size: number; orderCount: number }[] {
  if (!(step > 0)) return levels.map((l) => ({ price: l.price, size: l.size, orderCount: l.orderCount ?? 0 }));
  const d = decimalsOf(step);
  const buckets = new Map<string, { size: number; orderCount: number }>();
  for (const l of levels) {
    const units = l.price / step;
    // Tolerance so 100.00000000001 / 0.01 does not jump a bucket.
    const n = side === 'bid' ? Math.floor(units + 1e-9) : Math.ceil(units - 1e-9);
    const key = (n * step).toFixed(d);
    const b = buckets.get(key) ?? { size: 0, orderCount: 0 };
    b.size += l.size;
    b.orderCount += l.orderCount ?? 0;
    buckets.set(key, b);
  }
  const out = [...buckets.entries()].map(([p, b]) => ({ price: Number(p), size: b.size, orderCount: b.orderCount }));
  return out.sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
}

// ---------- Closing positions ----------

export class CloseSizeError extends Error {}

/**
 * Quantity to close for a percentage of a position, rounded DOWN to the
 * market's lot precision (never closes more than asked, never sends a size the
 * venue rejects for precision). 100% returns the full size.
 */
export function closeQuantity(size: number, pct: number, quantityDecimals: number, minOrderSize = 0): number {
  if (!(size > 0)) throw new CloseSizeError('No position to close');
  if (!(pct > 0) || pct > 1) throw new CloseSizeError('Choose a percentage between 1 and 100');
  if (pct === 1) return size;
  const f = 10 ** quantityDecimals;
  const q = Math.floor(size * pct * f + 1e-9) / f;
  if (q <= 0 || q < minOrderSize) {
    throw new CloseSizeError(`${Math.round(pct * 100)}% of this position is below the market's minimum order size. Close a larger share or all of it.`);
  }
  return q;
}

// ---------- Slippage ----------

export const SLIPPAGE_PRESETS = [0.1, 0.5, 1, 2, 5];
export const DEFAULT_SLIPPAGE_PCT = 1;

/**
 * The worst price a market order may fill at: the reference (best ask for a
 * buy, best bid for a sell, else mark) moved by the slippage tolerance, rounded
 * outward to the tick precision so the order still crosses the spread.
 */
export function slippageLimit(side: 'buy' | 'sell', reference: number, slippagePct: number, priceDecimals: number): number {
  if (!(reference > 0)) throw new Error('No reference price for this market');
  if (!(slippagePct > 0) || slippagePct > 50) throw new Error('Slippage must be between 0 and 50%');
  const raw = side === 'buy' ? reference * (1 + slippagePct / 100) : reference * (1 - slippagePct / 100);
  const f = 10 ** priceDecimals;
  return side === 'buy' ? Math.ceil(raw * f - 1e-9) / f : Math.floor(raw * f + 1e-9) / f;
}

// ---------- Chart lines ----------

export interface ChartLine { price: number; color: string; title: string; style: 'solid' | 'dashed' | 'dotted' }

export const LINE_COLORS = { entry: '#d4d4d4', liq: '#ff5252', order: '#7cc4ff', tp: '#00e676', sl: '#ff9f43' };

/**
 * Price lines for one market: position entry, liquidation, take-profit /
 * stop-loss triggers (from the open orders' `tpsl` fields), and resting limit
 * orders.
 */
export function chartLines(marketId: string, positions: Position[], orders: Order[], fmt: (n: number) => string): ChartLine[] {
  const lines: ChartLine[] = [];
  for (const p of positions) {
    if (p.marketId !== marketId || !(p.size > 0)) continue;
    const label = `${p.side === 'long' ? 'Long' : 'Short'} ${p.size}`;
    if (p.entryPrice > 0) lines.push({ price: p.entryPrice, color: LINE_COLORS.entry, title: `${label} entry`, style: 'solid' });
    if (p.liquidationPrice > 0) lines.push({ price: p.liquidationPrice, color: LINE_COLORS.liq, title: 'Liquidation', style: 'dashed' });
  }
  for (const o of orders) {
    if (o.marketId !== marketId) continue;
    if (o.status !== 'open' && o.status !== 'partial' && o.status !== 'pending' && o.status !== 'unknown') continue;
    if (o.tpsl) {
      // TP/SL act at the trigger price; their limit price is only used after triggering.
      const qty = o.tpsl.scope === 'position' ? 'position' : String(o.tpsl.armedQuantity ?? Math.max(0, o.size - (o.filledSize ?? 0)));
      lines.push({ price: o.tpsl.triggerPrice, color: o.tpsl.kind === 'tp' ? LINE_COLORS.tp : LINE_COLORS.sl, title: `${o.tpsl.kind === 'tp' ? 'TP' : 'SL'} ${qty}`, style: 'dotted' });
      continue;
    }
    if (!(o.price > 0) || o.type !== 'limit') continue;
    const remaining = Math.max(0, o.size - (o.filledSize ?? 0));
    lines.push({ price: o.price, color: LINE_COLORS.order, title: `${o.side === 'buy' ? 'Buy' : 'Sell'} ${remaining} @ ${fmt(o.price)}`, style: 'dashed' });
  }
  return lines;
}
