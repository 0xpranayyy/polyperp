/**
 * Polymarket Perps account notifications (REST `listNotifications` and the
 * session `notification` event). Types per @polymarket/bindings:
 * position_opened / _increased / _reduced / _closed, limit_order_canceled,
 * liquidation_warning, position_liquidated. There is no funding notification.
 */
export interface AppNotification {
  id: string;
  type: string;
  ts: number;
  read: boolean;
  instrumentId: number | null;
  raw: Record<string, unknown>;
}

export interface NotificationView { title: string; body: string; tone: 'neutral' | 'good' | 'bad' | 'warn' }

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : null;
};
const side = (v: unknown) => (v === 'buy' || v === 'long' ? 'Long' : v === 'sell' || v === 'short' ? 'Short' : '');
const orderKind = (v: unknown) => (v === 'take_profit' ? 'take profit' : v === 'stop_loss' ? 'stop loss' : v === 'limit' ? 'limit order' : v === 'market' ? 'market order' : null);

/** Normalise a REST entry `{ notification, readAt, ts }` or a WS payload into one shape. */
export function toAppNotification(input: { notification?: Record<string, unknown>; readAt?: unknown; ts?: unknown } | Record<string, unknown>, fallbackTs = Date.now()): AppNotification | null {
  const entry = input as { notification?: Record<string, unknown>; readAt?: unknown; ts?: unknown };
  const n = (entry.notification ?? input) as Record<string, unknown>;
  if (typeof n.id !== 'string' || typeof n.type !== 'string') return null;
  const ts = num(entry.ts) ?? fallbackTs;
  return {
    id: n.id,
    type: n.type,
    ts,
    read: entry.readAt != null,
    instrumentId: num(n.instrumentId ?? n.instrument_id),
    raw: n,
  };
}

/** Human text for a notification. `symbol` and `fmt` come from the market catalog. */
export function describeNotification(n: AppNotification, symbol: string, fmt: (price: number) => string): NotificationView {
  const r = n.raw;
  const s = side(r.side);
  const size = r.size ?? r.sizeClosed ?? r.size_closed;
  const price = num(r.avgPrice ?? r.avg_price ?? r.price);
  const pnl = num(r.pnl);
  const via = orderKind(r.orderType ?? r.order_type);
  const at = price != null ? ` at $${fmt(price)}` : '';
  const pnlText = pnl == null ? '' : ` · PnL ${pnl >= 0 ? '+' : '−'}$${Math.abs(pnl).toFixed(2)}`;
  switch (n.type) {
    case 'position_opened':
      return { title: `${s} ${symbol} opened`, body: `${size}${at}${r.leverage ? ` · ${r.leverage}×` : ''}${via ? ` · ${via}` : ''}`, tone: 'neutral' };
    case 'position_increased':
      return { title: `${s} ${symbol} increased`, body: `Now ${size}${at}${via ? ` · ${via}` : ''}`, tone: 'neutral' };
    case 'position_reduced':
      return { title: `${s} ${symbol} reduced`, body: `Now ${size}${at}${via ? ` · ${via}` : ''}`, tone: 'neutral' };
    case 'position_closed':
      return { title: `${s} ${symbol} closed${via ? ` by ${via}` : ''}`, body: `${size}${at}${pnlText}`, tone: pnl == null ? 'neutral' : pnl >= 0 ? 'good' : 'bad' };
    case 'limit_order_canceled':
      return { title: `Limit order cancelled on ${symbol}`, body: `${s} ${size}${at}`, tone: 'warn' };
    case 'liquidation_warning': {
      const mark = num(r.markPrice ?? r.mark_price);
      const liq = num(r.liquidationPrice ?? r.liq_price);
      return { title: `Liquidation warning on ${symbol}`, body: `Mark ${mark != null ? `$${fmt(mark)}` : '—'} · liquidation ${liq != null ? `$${fmt(liq)}` : '—'}`, tone: 'bad' };
    }
    case 'position_liquidated':
      return { title: `${s} ${symbol} liquidated`, body: `${size} closed${pnlText}${r.viaBackstop || r.via_backstop ? ' · via backstop' : ''}`, tone: 'bad' };
    default:
      return { title: `Account update on ${symbol}`, body: n.type.replace(/_/g, ' '), tone: 'neutral' };
  }
}

/** Merge new notifications into a list: de-duplicated by id, newest first, capped. */
export function mergeNotifications(current: AppNotification[], incoming: AppNotification[], cap = 100): AppNotification[] {
  const byId = new Map(current.map((n) => [n.id, n]));
  for (const n of incoming) byId.set(n.id, { ...byId.get(n.id), ...n, read: n.read || !!byId.get(n.id)?.read });
  return [...byId.values()].sort((a, b) => b.ts - a.ts).slice(0, cap);
}

/** Types worth an in-app toast as they happen. */
export const URGENT_TYPES = new Set(['liquidation_warning', 'position_liquidated', 'limit_order_canceled']);
