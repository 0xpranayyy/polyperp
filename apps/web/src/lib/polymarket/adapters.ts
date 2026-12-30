import type { PerpsAccountFill, PerpsBook, PerpsCandle, PerpsInstrument, PerpsOrder, PerpsPortfolio, PerpsPublicTrade, PerpsTicker } from '@polymarket/client';
import type { PerpsAccountFundingPayment, PerpsDeposit, PerpsWithdrawal } from '@polymarket/bindings/perps';
import type { AssetClass, Candle, Fill, FundingPayment, LedgerEntry, Market, Order, OrderBook, Position, Trade, Wallet } from '@polyperp/shared';
import { signedFunding } from '@/lib/funding-history';

function mapCategory(c: string): AssetClass {
  switch (c.toLowerCase()) {
    case 'crypto': return 'crypto';
    case 'equity':
    case 'equities':
    case 'pre_ipo': return 'equity';
    case 'index':
    case 'indices': return 'index';
    case 'commodity':
    case 'commodities': return 'commodity';
    default: return 'other';
  }
}

/** Optional instrument fields that postdate the pinned SDK's schema. */
type InstrumentExtras = {
  closeOnly?: boolean;
  settlement?: unknown;
  displaySymbol?: string;
};

const num = (v: unknown, fallback = 0): number => {
  const n = parseFloat(String(v));
  return Number.isFinite(n) ? n : fallback;
};

/** `"1h"` → 1. Docs: every Perps instrument reports its own charge window. */
export function parseFundingIntervalHours(interval: unknown): number {
  const m = /^(\d+(?:\.\d+)?)h$/.exec(String(interval ?? ''));
  const h = m ? parseFloat(m[1]) : NaN;
  return Number.isFinite(h) && h > 0 ? h : 1;
}

/**
 * Maintenance margin rate. Docs (/perps/learn-about-trading/margin):
 * `MM = Notional × MMR` where `MMR = 0.5 / MaxLeverage`, flat per market and
 * independent of position size, risk tier, and configured leverage.
 */
export function maintenanceMarginRate(maxLeverage: number): number {
  return maxLeverage > 0 ? 0.5 / maxLeverage : 0;
}

export function instrumentToMarket(inst: PerpsInstrument, ticker?: PerpsTicker): Market {
  const id = String(inst.id);
  const extras = inst as PerpsInstrument & InstrumentExtras;
  const mark = ticker ? num(ticker.markPrice) : 0;
  const index = ticker ? num(ticker.indexPrice, mark) : mark;
  const last = ticker ? num(ticker.lastPrice, mark) : mark;
  const funding = ticker ? num(ticker.fundingRate) : 0;
  const oi = ticker ? num(ticker.openInterest) : 0;
  const openRaw = ticker && 'openPrice' in ticker
    ? (ticker as { openPrice?: string }).openPrice
    : undefined;
  const open = openRaw != null ? num(openRaw) : 0;
  const vol = ticker && 'volume24h' in ticker ? num((ticker as { volume24h?: string }).volume24h) : 0;
  const change24h = open > 0 ? ((mark - open) / open) * 100 : 0;

  const minNotional = num(inst.minNotional);
  const tickSize = Math.pow(10, -inst.priceDecimals);
  const stepSize = Math.pow(10, -inst.quantityDecimals);
  // Smallest quantity that still clears min_notional at the current mark.
  // Rounded to the lot precision: `13 * 0.00001` is 0.00013000000000000002 in floats.
  const minOrderSize = Number((mark > 0 && minNotional > 0
    ? Math.max(stepSize, Math.ceil((minNotional / mark) / stepSize) * stepSize)
    : stepSize).toFixed(inst.quantityDecimals));

  return {
    id,
    instrumentId: inst.id,
    symbol: inst.symbol,
    displaySymbol: extras.displaySymbol ?? undefined,
    name: inst.baseAsset,
    assetClass: mapCategory(String(inst.category)),
    venueCategory: String(inst.category),
    maxLeverage: inst.maxLeverage,
    maintenanceMarginPct: maintenanceMarginRate(inst.maxLeverage),
    // IM is `Notional / configuredLeverage`, so there is no flat market rate.
    // Reported at max leverage purely as a floor for display.
    initialMarginPct: inst.maxLeverage > 0 ? 1 / inst.maxLeverage : 0,
    tickSize,
    minOrderSize,
    indexPrice: index,
    markPrice: mark,
    perpPrice: last,
    fundingRate: funding,
    // No ticker value means "unknown", not "now" — a now fallback renders the
    // funding clock as though settlement were due this instant.
    nextFundingTime: ticker?.nextFunding
      ? new Date(Number(ticker.nextFunding)).toISOString()
      : '',
    change24h,
    volume24h: vol,
    volume24hAvailable: ticker != null && 'volume24h' in ticker && ticker.volume24h != null && Number.isFinite(parseFloat(String(ticker.volume24h))),
    openPrice24h: open > 0 ? open : undefined,
    openInterest: oi,
    takerDelayMs: 0,
    priceDecimals: inst.priceDecimals,
    quantityDecimals: inst.quantityDecimals,
    tickerTimestamp: ticker?.timestamp,
    feeOverride: inst.feeOverride ?? undefined,

    fundingIntervalHours: parseFundingIntervalHours(inst.fundingInterval),
    minNotional,
    maxMarketNotional: num(inst.maxMarketNotional, Infinity),
    maxLimitNotional: num(inst.maxLimitNotional, Infinity),
    riskTiers: (inst.riskTiers ?? [])
      .map((t) => ({ lowerBound: num(t.lowerBound), maxLeverage: t.maxLeverage }))
      .sort((a, b) => a.lowerBound - b.lowerBound),
    isolatedOnly: inst.isolatedOnly ?? false,
    maxOrderCount: inst.maxOrderCount,
    priceBounds: num(inst.priceBounds),
    liquidationFee: num(inst.liquidationFee),
    closeOnly: extras.closeOnly ?? false,
    settled: extras.settlement != null,
  };
}

export function perpsBookToOrderBook(marketId: string, book: PerpsBook): OrderBook {
  const toLevel = (l: { price: string; quantity: string } | [string, string]) => {
    if (Array.isArray(l)) {
      return { price: parseFloat(l[0]), size: parseFloat(l[1]), orderCount: 1 };
    }
    return { price: parseFloat(String(l.price)), size: parseFloat(String(l.quantity)), orderCount: 1 };
  };
  return {
    marketId,
    bids: (book.bids ?? []).map(toLevel),
    asks: (book.asks ?? []).map(toLevel),
    timestamp: book.timestamp ? new Date(Number(book.timestamp)).toISOString() : new Date().toISOString(),
    sequence: Number(book.sequence ?? 0),
  };
}

export function perpsCandleToCandle(c: PerpsCandle): Candle {
  return {
    time: Number(c.timestamp),
    open: parseFloat(String(c.open)),
    high: parseFloat(String(c.high)),
    low: parseFloat(String(c.low)),
    close: parseFloat(String(c.close)),
    volume: parseFloat(String(c.volume ?? 0)),
  };
}

export function perpsTradeToTrade(t: PerpsPublicTrade, marketId: string): Trade {
  return {
    id: String(t.tradeId ?? `${marketId}-${t.timestamp}`),
    marketId,
    buyOrderId: '',
    sellOrderId: '',
    buyUserId: '',
    sellUserId: '',
    price: parseFloat(String(t.price)),
    size: parseFloat(String(t.quantity)),
    sequence: 0,
    timestamp: new Date(Number(t.timestamp)).toISOString(),
  };
}

/**
 * Maps an exchange order status to our union. Preserve unrecognized states as
 * `unknown`; treating a new venue status as cancelled could hide a live order.
 */
export function mapOrderStatus(raw: string, filled: number, total: number): Order['status'] {
  const partialOr = (fallback: Order['status']): Order['status'] =>
    filled > 0 && filled < total ? 'partial' : fallback;

  switch (raw) {
    case 'filled':
      return 'filled';
    case 'partial':
      return 'partial';

    // Live on the book, or on its way there.
    case 'accepted':
    case 'open':
      return partialOr('open');
    // TP/SL legs waiting on their trigger are live orders from the user's view.
    case 'untriggered':
    case 'armed':
    case 'triggered':
      return partialOr('open');

    // Terminal, user- or engine-initiated cancels.
    case 'cancelled':
    case 'canceled':
    case 'auto_cancelled':
    case 'ioc_no_fill':
    case 'fok_unfilled':
    case 'stp_cancelled':
    case 'parent_cancelled':
    case 'order_expired':
    case 'expired':
    case 'position_closed':
    case 'position_flipped':
    case 'sweep_cap_exceeded':
    case 'resting_order_limit_exceeded':
    // Polymarket documents these restriction outcomes as terminal order
    // cancellations. Keep partial executions visible when one occurred.
    case 'account_restricted':
    case 'self_excluded':
      return partialOr('cancelled');
    case 'ioc_expired':
      return partialOr('cancelled');

    // Terminal rejections.
    case 'rejected':
    case 'post_only_rejected':
    case 'zero_quantity':
    case 'duplicate_order':
    case 'order_not_found':
    case 'reduce_only_invalid':
    case 'reduce_only_expired':
    case 'reduce_only_invalid_at_trigger':
    case 'below_min_notional':
    case 'instrument_disabled':
    case 'insufficient_margin_at_fill':
    case 'mark_price_unavailable':
      return partialOr('rejected');

    // The status only says a prior action found a terminal order; it does not
    // reveal whether that order filled, expired, or was cancelled.
    case 'order_already_terminal':
      return 'unknown';

    // Added 2026-09-27 for instrument delisting.
    case 'instrument_close_only':
      return 'close_only';
    case 'instrument_settled':
      return 'settled';

    default:
      return partialOr('unknown');
  }
}

export function perpsOrderToOrder(o: PerpsOrder, marketId: string): Order {
  const raw = String(o.status).toLowerCase();
  const filled = parseFloat(String(o.filledQuantity));
  const total = parseFloat(String(o.quantity));
  const status = mapOrderStatus(raw, filled, total);

  return {
    id: String(o.id),
    userId: '',
    marketId,
    side: String(o.side).toLowerCase() === 'buy' ? 'buy' : 'sell',
    type: 'limit',
    price: parseFloat(String(o.price)),
    size: total,
    filledSize: filled,
    leverage: 1,
    marginMode: 'cross',
    timeInForce: String(o.timeInForce).toUpperCase() as Order['timeInForce'],
    postOnly: o.postOnly ?? false,
    reduceOnly: o.reduceOnly ?? false,
    status,
    venueStatus: raw,
    clientOrderId: o.clientOrderId,
    sequence: 0,
    createdAt: new Date(Number(o.createdTimestamp)).toISOString(),
    updatedAt: new Date(Number(o.updatedTimestamp)).toISOString(),
    ...(o.tpSl && Number.isFinite(parseFloat(String(o.tpSl.triggerPrice)))
      ? {
          tpsl: {
            kind: String(o.tpSl.kind) === 'tp' ? 'tp' as const : 'sl' as const,
            scope: String(o.tpSl.scope) === 'position' ? 'position' as const : 'order' as const,
            triggerPrice: parseFloat(String(o.tpSl.triggerPrice)),
            ...(o.tpSl.armedQuantity != null ? { armedQuantity: parseFloat(String(o.tpSl.armedQuantity)) } : {}),
          },
        }
      : {}),
  };
}

const isBuySide = (side: unknown): boolean => {
  const s = String(side).toLowerCase();
  return s === 'buy' || s === 'long' || s === 'bid';
};

export function perpsFillToFill(f: PerpsAccountFill, marketId: string): Fill {
  // `settlement` postdates the pinned SDK schema.
  const extras = f as PerpsAccountFill & { settlement?: boolean };
  const fee = num(f.fee);
  const builderFee = num(f.builderFee);
  return {
    // trade_id is unique per fill; order_id+timestamp collides when one order
    // fills against several makers inside the same millisecond.
    id: `${f.tradeId}`,
    tradeId: String(f.tradeId ?? ''),
    orderId: String(f.orderId),
    userId: '',
    marketId,
    side: isBuySide(f.side) ? 'buy' : 'sell',
    price: num(f.price),
    size: num(f.quantity),
    fee,
    builderFee,
    totalFee: f.totalFee != null ? num(f.totalFee) : fee + builderFee,
    isMaker: !f.taker,
    timestamp: new Date(Number(f.timestamp)).toISOString(),
    pnl: num(f.pnl),
    isLiquidation: f.liquidation ?? false,
    isSettlement: extras.settlement ?? false,
    previousSize: num(f.previousSize),
    previousEntryPrice: num(f.previousEntryPrice) || undefined,
    txHash: f.hash ? String(f.hash) : undefined,
  };
}

/** Map WebSocket session fill events (docs: fills channel). */
export function sessionFillToFill(
  f: {
    tradeId: unknown;
    orderId: unknown;
    instrumentId: unknown;
    side: unknown;
    price: unknown;
    quantity: unknown;
    fee?: unknown;
    builderFee?: unknown;
    totalFee?: unknown;
    pnl?: unknown;
    liquidation?: boolean;
    settlement?: boolean;
    taker?: boolean;
    timestamp: unknown;
  },
  marketId: string,
): Fill {
  const fee = num(f.fee);
  const builderFee = num(f.builderFee);
  return {
    id: `${f.tradeId}`,
    tradeId: String(f.tradeId ?? ''),
    orderId: String(f.orderId),
    userId: '',
    marketId,
    side: isBuySide(f.side) ? 'buy' : 'sell',
    price: num(f.price),
    size: num(f.quantity),
    fee,
    builderFee,
    totalFee: f.totalFee != null ? num(f.totalFee) : fee + builderFee,
    isMaker: f.taker === false,
    timestamp: new Date(Number(f.timestamp)).toISOString(),
    pnl: num(f.pnl),
    isLiquidation: f.liquidation ?? false,
    isSettlement: f.settlement ?? false,
  };
}

export function portfolioToPositions(portfolio: PerpsPortfolio, markets: Market[]): Position[] {
  const asOf = portfolio.timestamp
    ? new Date(Number(portfolio.timestamp)).toISOString()
    : new Date().toISOString();

  return portfolio.positions.map((p) => {
    const market = markets.find((m) => m.instrumentId === p.instrumentId);
    const size = parseFloat(String(p.size));
    const absSize = Math.abs(size);
    const positionValue = num(p.positionValue);
    return {
      id: `${p.instrumentId}`,
      userId: '',
      marketId: market?.id ?? String(p.instrumentId),
      symbol: p.symbol ?? market?.symbol ?? String(p.instrumentId),
      side: (size >= 0 ? 'long' : 'short') as Position['side'],
      size: absSize,
      entryPrice: num(p.entryPrice),
      markPrice: market?.markPrice ?? (absSize > 0 ? positionValue / absSize : 0),
      leverage: p.leverage ?? 1,
      marginMode: (p.cross ? 'cross' : 'isolated') as Position['marginMode'],
      margin: num(p.initialMargin),
      liquidationPrice: num(p.liquidationPrice),
      unrealizedPnl: num(p.unrealizedPnl),
      realizedPnl: 0,
      fundingPaid: num(p.cumulativeFunding),
      updatedAt: asOf,
      // Exchange-reported, so no need to re-derive MM from the rate.
      maintenanceMargin: num(p.maintenanceMargin),
      positionValue,
      returnOnEquity: num(p.returnOnEquity),
    };
  }).filter((p) => p.size > 0);
}

/**
 * Order-margin budget. Prefers the exchange's own `available_order_margin`
 * when the API reports it; otherwise `equity - reservedInitialMargin`, which is
 * the pre-trade check the matching engine applies.
 *
 * Deliberately not `withdrawable`: that subtracts the 10%-of-notional
 * withdrawal floor, which does not gate opening a position. Using it here
 * refused orders the exchange would have accepted whenever an account held
 * positions above 10x. Docs: /perps/learn-about-trading/margin
 */
export function portfolioToWallet(portfolio: PerpsPortfolio): Wallet {
  const p = portfolio as PerpsPortfolio & {
    availableOrderMargin?: unknown;
    inLiquidation?: boolean;
    feeTier?: number;
  };
  const equity = num(portfolio.margin.totalAccountValue);
  const initialMargin = num(portfolio.margin.totalInitialMargin);
  const maintenanceMargin = num(portfolio.margin.totalMaintenanceMargin);
  const positionValue = portfolio.margin.totalPositionValue == null
    ? undefined
    : num(portfolio.margin.totalPositionValue);
  const withdrawable = num(portfolio.withdrawable);

  const orderMargin = p.availableOrderMargin != null
    ? num(p.availableOrderMargin)
    : Math.max(0, equity - initialMargin);

  const isolatedMargin = portfolio.positions.reduce(
    (sum, pos) => (pos.cross ? sum : sum + num(pos.initialMargin)),
    0,
  );

  return {
    userId: '',
    balancePusd: equity,
    availableBalance: orderMargin,
    marginUsed: initialMargin,
    isolatedMargin,
    withdrawable,
    maintenanceMargin,
    positionValue,
    inLiquidation: p.inLiquidation ?? false,
    feeTier: p.feeTier,
  };
}

/** Deposit statuses: pending | confirmed | removed (chain reorg). */
export function depositStatusToSettlement(status: string): LedgerEntry['status'] {
  const s = status.toLowerCase();
  if (s === 'confirmed') return 'confirmed';
  if (s === 'pending') return 'pending';
  if (s === 'removed') return 'failed';
  return 'submitted';
}

/**
 * Withdrawal statuses (docs: perps/account-management#withdrawals):
 * pending, confirmed, removed (reorg) and failed (reverted, credited back).
 * The set can grow; unknown values stay "submitted" rather than being guessed.
 */
export function withdrawalStatusToSettlement(status: string): LedgerEntry['status'] {
  const s = status.toLowerCase();
  if (s === 'confirmed') return 'confirmed';
  if (s === 'pending') return 'pending';
  if (s === 'failed' || s === 'removed') return 'failed';
  return 'submitted';
}

export function perpsDepositToLedgerEntry(d: PerpsDeposit): LedgerEntry {
  const status = String(d.status).toLowerCase();
  return {
    id: String(d.hash),
    userId: '',
    type: 'deposit',
    amount: Number(d.amount) / 1e6,
    refId: String(d.hash),
    timestamp: new Date(Number(d.createdTimestamp)).toISOString(),
    description: status === 'removed'
      ? 'Removed by a chain reorganization'
      : status === 'confirmed'
        ? 'Credited to Perps'
        : `${d.confirmations}/${d.requiredConfirmations} confirmations`,
    status: depositStatusToSettlement(status),
  };
}

export function perpsWithdrawalToLedgerEntry(w: PerpsWithdrawal): LedgerEntry {
  const status = String(w.status).toLowerCase();
  // `amount` is base units; `fee` is a decimal string. How the fee applies is
  // not documented, so it is shown alongside the amount rather than summed.
  const fee = parseFloat(String(w.fee ?? 0));
  const feeNote = fee > 0 ? ` · fee $${fee.toFixed(2)}` : '';
  const detail = status === 'failed'
    ? 'Reverted on-chain, credited back'
    : status === 'removed'
      ? 'Removed by a chain reorganization'
      : status === 'confirmed'
        ? 'Sent to your wallet'
        : w.hash ? `${w.confirmations}/${w.requiredConfirmations} confirmations` : 'Awaiting on-chain transaction';
  return {
    id: `wd-${w.withdrawalId}`,
    userId: '',
    type: 'withdraw',
    amount: -(Number(w.amount) / 1e6),
    refId: w.hash ? String(w.hash) : String(w.withdrawalId),
    timestamp: new Date(Number(w.createdTimestamp)).toISOString(),
    description: `${detail}${feeNote}`,
    status: withdrawalStatusToSettlement(status),
  };
}

export function perpsFundingPaymentToFundingPayment(
  p: PerpsAccountFundingPayment,
  marketId: string,
): FundingPayment {
  const rate = parseFloat(String(p.fundingRate));
  const size = parseFloat(String(p.size));
  // Direction from rate × signed size (positive rate: longs pay shorts), not from
  // the sign of `funding`, which the API only describes as "funding paid".
  const { amount, direction } = signedFunding(rate, size, parseFloat(String(p.funding)));
  return {
    // The API's own id is unique per payment; instrument + timestamp is not.
    id: String(p.id),
    marketId,
    positionId: String(p.instrumentId),
    userId: '',
    rate,
    amount,
    timestamp: new Date(Number(p.timestamp)).toISOString(),
    size,
    asset: p.fundingAsset,
    direction,
  };
}

export function findFeaturedMarket(markets: Market[]): Market | undefined {
  return markets.find((m) => m.symbol === 'BTC-USD' || m.symbol === 'BTC-PERP') ?? markets[0];
}

/** Legacy local-demo slugs → Polymarket symbol */
const LEGACY_SLUGS: Record<string, string> = {
  'btc-perp': 'BTC-USD',
  'eth-perp': 'ETH-USD',
  'sol-perp': 'SOL-USD',
  'ndx-perp': 'NAS100-USD',
  'nas100-perp': 'NAS100-USD',
  'sp500-perp': 'SP500-USD',
  'gold-perp': 'GOLD-USD',
};

export function resolveMarketFromRoute(markets: Market[], routeId: string): Market | undefined {
  const direct = markets.find((m) => m.id === routeId || String(m.instrumentId) === routeId);
  if (direct) return direct;

  const symbol = LEGACY_SLUGS[routeId.toLowerCase()] ?? routeId.toUpperCase();
  return markets.find((m) => m.symbol === symbol || m.symbol === `${symbol}-USD`);
}
