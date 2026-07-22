import type { PerpsAccountFill, PerpsBook, PerpsCandle, PerpsInstrument, PerpsOrder, PerpsPortfolio, PerpsPublicTrade, PerpsTicker } from '@polymarket/client';
import type { PerpsAccountFundingPayment, PerpsDeposit, PerpsWithdrawal } from '@polymarket/bindings/perps';
import type { AssetClass, Candle, Fill, FundingPayment, LedgerEntry, Market, Order, OrderBook, Position, Trade, Wallet } from '@polyperp/shared';

function mapCategory(c: string): AssetClass {
  if (c === 'crypto') return 'crypto';
  if (c === 'equity' || c === 'equities') return 'equity';
  if (c === 'index' || c === 'indices') return 'index';
  return 'commodity';
}

export function instrumentToMarket(inst: PerpsInstrument, ticker?: PerpsTicker): Market {
  const id = String(inst.id);
  const mark = ticker ? parseFloat(String(ticker.markPrice)) : 0;
  const index = ticker ? parseFloat(String(ticker.indexPrice)) : mark;
  const last = ticker ? parseFloat(String(ticker.lastPrice)) : mark;
  const funding = ticker ? parseFloat(String(ticker.fundingRate)) : 0;
  const oi = ticker ? parseFloat(String(ticker.openInterest)) : 0;
  const open = ticker && 'openPrice' in ticker ? parseFloat(String((ticker as { openPrice?: string }).openPrice ?? mark)) : mark;
  const vol = ticker && 'volume24h' in ticker ? parseFloat(String((ticker as { volume24h?: string }).volume24h ?? 0)) : 0;
  const change24h = open > 0 ? ((mark - open) / open) * 100 : 0;
  const minSize = Math.pow(10, -inst.quantityDecimals);

  return {
    id,
    instrumentId: inst.id,
    symbol: inst.symbol,
    name: inst.baseAsset,
    assetClass: mapCategory(String(inst.category)),
    maxLeverage: inst.maxLeverage,
    maintenanceMarginPct: 0.05,
    initialMarginPct: 0.1,
    tickSize: Math.pow(10, -inst.priceDecimals),
    minOrderSize: minSize,
    indexPrice: index,
    markPrice: mark,
    perpPrice: last,
    fundingRate: funding,
    nextFundingTime: ticker?.nextFunding
      ? new Date(Number(ticker.nextFunding)).toISOString()
      : new Date().toISOString(),
    change24h,
    volume24h: vol,
    openPrice24h: open,
    openInterest: oi,
    takerDelayMs: 0,
    priceDecimals: inst.priceDecimals,
    quantityDecimals: inst.quantityDecimals,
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

export function perpsOrderToOrder(o: PerpsOrder, marketId: string): Order {
  const raw = String(o.status).toLowerCase();
  const filled = parseFloat(String(o.filledQuantity));
  const total = parseFloat(String(o.quantity));
  let status: Order['status'] = 'open';
  if (raw === 'filled') status = 'filled';
  else if (raw === 'open') status = 'open';
  else if (raw === 'cancelled' || raw === 'canceled' || raw === 'ioc_no_fill' || raw === 'stp_cancelled') status = 'cancelled';
  else if (raw === 'rejected') status = 'rejected';
  else if (raw === 'ioc_expired' && filled > 0 && filled < total) status = 'partial';
  else if (raw === 'ioc_expired') status = 'cancelled';
  else if (filled > 0 && filled < total) status = 'partial';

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
    clientOrderId: o.clientOrderId,
    sequence: 0,
    createdAt: new Date(Number(o.createdTimestamp)).toISOString(),
    updatedAt: new Date(Number(o.updatedTimestamp)).toISOString(),
  };
}

export function perpsFillToFill(f: PerpsAccountFill, marketId: string): Fill {
  return {
    id: `${f.orderId}-${f.timestamp}`,
    tradeId: String(f.tradeId ?? ''),
    orderId: String(f.orderId),
    userId: '',
    marketId,
    side: String(f.side).toLowerCase() === 'buy' || String(f.side).toLowerCase() === 'long' ? 'buy' : 'sell',
    price: parseFloat(String(f.price)),
    size: parseFloat(String(f.quantity)),
    fee: parseFloat(String(f.fee ?? 0)),
    isMaker: 'liquidityRole' in f ? String((f as { liquidityRole?: string }).liquidityRole).toLowerCase() === 'maker' : !('taker' in f && (f as { taker?: boolean }).taker),
    timestamp: new Date(Number(f.timestamp)).toISOString(),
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
    taker?: boolean;
    timestamp: unknown;
  },
  marketId: string,
): Fill {
  return {
    id: `${f.orderId}-${f.timestamp}`,
    tradeId: String(f.tradeId ?? ''),
    orderId: String(f.orderId),
    userId: '',
    marketId,
    side: String(f.side).toLowerCase() === 'buy' || String(f.side).toLowerCase() === 'long' ? 'buy' : 'sell',
    price: parseFloat(String(f.price)),
    size: parseFloat(String(f.quantity)),
    fee: parseFloat(String(f.fee ?? 0)),
    isMaker: f.taker === false,
    timestamp: new Date(Number(f.timestamp)).toISOString(),
  };
}

export function portfolioToPositions(portfolio: PerpsPortfolio, markets: Market[]): Position[] {
  return portfolio.positions.map((p) => {
    const market = markets.find((m) => m.instrumentId === p.instrumentId);
    const size = parseFloat(String(p.size));
    return {
      id: `${p.instrumentId}`,
      userId: '',
      marketId: market?.id ?? String(p.instrumentId),
      symbol: p.symbol ?? market?.symbol ?? String(p.instrumentId),
      side: (size >= 0 ? 'long' : 'short') as Position['side'],
      size: Math.abs(size),
      entryPrice: parseFloat(String(p.entryPrice)),
      markPrice: market?.markPrice ?? parseFloat(String(p.positionValue)) / (Math.abs(size) || 1),
      leverage: p.leverage ?? 1,
      marginMode: (p.cross ? 'cross' : 'isolated') as Position['marginMode'],
      margin: parseFloat(String(p.initialMargin)),
      liquidationPrice: parseFloat(String(p.liquidationPrice)),
      unrealizedPnl: parseFloat(String(p.unrealizedPnl)),
      realizedPnl: 0,
      fundingPaid: parseFloat(String(p.cumulativeFunding)),
      updatedAt: new Date().toISOString(),
    };
  }).filter((p) => p.size > 0);
}

export function portfolioToWallet(portfolio: PerpsPortfolio): Wallet {
  const total = parseFloat(String(portfolio.margin.totalAccountValue));
  const available = parseFloat(String(portfolio.withdrawable));
  return {
    userId: '',
    balancePusd: total,
    availableBalance: available,
    marginUsed: Math.max(0, total - available),
    isolatedMargin: 0,
  };
}

function depositStatusToSettlement(status: string): LedgerEntry['status'] {
  const s = status.toLowerCase();
  if (s === 'confirmed') return 'confirmed';
  if (s === 'pending') return 'pending';
  if (s === 'removed') return 'failed';
  return 'submitted';
}

export function perpsDepositToLedgerEntry(d: PerpsDeposit): LedgerEntry {
  return {
    id: String(d.hash),
    userId: '',
    type: 'deposit',
    amount: Number(d.amount) / 1e6,
    refId: String(d.hash),
    timestamp: new Date(Number(d.createdTimestamp)).toISOString(),
    description: `Deposit · ${d.confirmations}/${d.requiredConfirmations} confirmations`,
    status: depositStatusToSettlement(String(d.status)),
  };
}

export function perpsWithdrawalToLedgerEntry(w: PerpsWithdrawal): LedgerEntry {
  const fee = parseFloat(String(w.fee ?? 0));
  const gross = Number(w.amount) / 1e6;
  return {
    id: `wd-${w.withdrawalId}`,
    userId: '',
    type: 'withdraw',
    amount: -(gross + fee),
    refId: w.hash ? String(w.hash) : String(w.withdrawalId),
    timestamp: new Date(Number(w.createdTimestamp)).toISOString(),
    description: w.hash
      ? `Withdrawal · ${w.confirmations}/${w.requiredConfirmations} confirmations`
      : `Withdrawal · ${String(w.status)}`,
    status: depositStatusToSettlement(String(w.status)),
  };
}

export function perpsFundingPaymentToFundingPayment(
  p: PerpsAccountFundingPayment,
  marketId: string,
): FundingPayment {
  return {
    id: `${p.instrumentId}-${p.timestamp}`,
    marketId,
    positionId: String(p.instrumentId),
    userId: '',
    rate: parseFloat(String(p.fundingRate)),
    amount: parseFloat(String(p.funding)),
    timestamp: new Date(Number(p.timestamp)).toISOString(),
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
