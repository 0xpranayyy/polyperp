import {
  OrderSide,
  PerpsTimeInForce,
  type PerpsBook,
  type PerpsInstrument,
  type PlacePerpsOrderRequest,
} from '@polymarket/client';
import type { Market, PlaceOrderRequest, Position, Order, Wallet } from '@polyperp/shared';
import {
  calcInitialMargin,
  checkLeverage,
  checkNotionalCap,
  formatQuantized,
  quantize,
  worstCaseNotional,
  type RoundingDirection,
} from '@polyperp/shared';
import { TradingError } from '@/lib/trading-errors';
import { slippageLimit } from '@/lib/trading-tools';

/**
 * Format a price or quantity for the wire.
 *
 * Enforces BOTH exchange limits — instrument decimal places and the 5
 * significant-figure cap — not just decimals. `toFixed(decimals)` alone passes
 * the decimal check and still gets rejected with `price exceeds allowed
 * significant figures` on anything above 99999.
 *
 * `direction` should be conservative for the side: buy limits round down, sell
 * limits round up, quantities always down.
 */
export function formatPerpsDecimal(
  value: number,
  decimals: number,
  direction: RoundingDirection = 'nearest',
): string {
  return formatQuantized(value, decimals, direction);
}

/** Price rounding that never makes a limit order more aggressive than asked. */
function priceDirection(side: 'buy' | 'sell'): RoundingDirection {
  return side === 'buy' ? 'down' : 'up';
}

/** A user limit must never be rounded into a more aggressive price. */
export function formatLimitOrderPrice(side: 'buy' | 'sell', price: number, priceDecimals: number): string {
  if (!Number.isFinite(price) || price <= 0) throw new TradingError('Enter a valid limit price', 'VALIDATION');
  return formatPerpsDecimal(price, priceDecimals, priceDirection(side));
}

/** 32-char lowercase hex client order id (docs: optional tracking id). */
export function newClientOrderId(): string {
  // Older mobile wallet browsers may implement Web Crypto without the newer
  // randomUUID helper. Keep the same UUIDv4 entropy/format via getRandomValues
  // so an unsupported convenience API cannot prevent order submission.
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) {
    throw new TradingError('Secure random number generation is unavailable', 'UNKNOWN');
  }
  const id = typeof cryptoApi.randomUUID === 'function'
    ? cryptoApi.randomUUID().replace(/-/g, '')
    : uuidV4FromRandomValues(cryptoApi);
  // Docs: `client order id cannot be all zeros`.
  return /^0+$/.test(id) ? newClientOrderId() : id;
}

function uuidV4FromRandomValues(cryptoApi: Crypto): string {
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Protective limit price for an IOC that is meant to cross.
 *
 * Rounds in the AGGRESSIVE direction (buy up, sell down) — the opposite of a
 * user-specified limit. Rounding a buy's protective limit down below the best
 * ask would leave it resting instead of crossing, turning a market order into
 * an immediate `ioc_no_fill`.
 */
export function aggressiveLimitPrice(
  side: 'buy' | 'sell',
  book: PerpsBook | null,
  markPrice: number,
  priceDecimals: number,
): string {
  const direction: RoundingDirection = side === 'buy' ? 'up' : 'down';
  if (book) {
    if (side === 'buy' && book.asks?.length) {
      const ask = parseFloat(String(book.asks[0].price));
      if (Number.isFinite(ask)) return formatPerpsDecimal(ask, priceDecimals, direction);
    }
    if (side === 'sell' && book.bids?.length) {
      const bid = parseFloat(String(book.bids[0].price));
      if (Number.isFinite(bid)) return formatPerpsDecimal(bid, priceDecimals, direction);
    }
  }
  return formatPerpsDecimal(markPrice, priceDecimals, direction);
}

/**
 * Wire-format worst price for a slippage-limited market order. Venue precision
 * (decimals and 5 significant figures) can be coarser than the tolerance:
 * round inward so the cap is never looser than chosen, but outward if inward
 * rounding would stop the order crossing the reference price.
 */
export function worstMarketPrice(side: 'buy' | 'sell', reference: number, slippagePct: number, priceDecimals: number): string {
  const raw = slippageLimit(side, reference, slippagePct, priceDecimals);
  const inward = formatPerpsDecimal(raw, priceDecimals, priceDirection(side));
  const crosses = side === 'buy' ? parseFloat(inward) >= reference : parseFloat(inward) <= reference;
  return crosses ? inward : formatPerpsDecimal(raw, priceDecimals, side === 'buy' ? 'up' : 'down');
}

export function buildPlaceOrderRequest(
  market: Market,
  order: PlaceOrderRequest,
  book: PerpsBook | null,
  clientOrderId?: string,
): PlacePerpsOrderRequest | import('@polymarket/client').PlacePerpsOrderWithTpSlRequest {
  const instrumentId = market.instrumentId!;
  const priceDecimals = market.priceDecimals ?? 2;
  const qDecimals = market.quantityDecimals ?? 4;
  const side = order.side === 'buy' ? OrderSide.BUY : OrderSide.SELL;
  // Quantity always rounds down: never trade more than the user asked for.
  const quantity = formatPerpsDecimal(order.size, qDecimals, 'down');
  const reduceOnly = order.reduceOnly ?? false;
  const cloid = clientOrderId ?? newClientOrderId();

  if (order.type === 'market') {
    // With a tolerance set, the market order becomes an IOC limit at the worst
    // acceptable price: it fills against the book up to that price and the rest
    // is cancelled, instead of sweeping the book without a bound.
    let worst: string | undefined;
    if (order.maxSlippagePct != null && order.maxSlippagePct > 0) {
      const best = order.side === 'buy' ? book?.asks?.[0]?.price : book?.bids?.[0]?.price;
      const reference = best != null && Number.isFinite(parseFloat(String(best))) ? parseFloat(String(best)) : market.markPrice;
      worst = worstMarketPrice(order.side, reference, order.maxSlippagePct, priceDecimals);
    }
    return attachTpSl({
      instrumentId,
      side,
      ...(worst ? { price: worst } : {}),
      quantity,
      timeInForce: PerpsTimeInForce.IOC,
      reduceOnly,
      clientOrderId: cloid,
    }, order, priceDecimals);
  }

  const price = order.price != null
    ? formatLimitOrderPrice(order.side, order.price, priceDecimals)
    : aggressiveLimitPrice(order.side, book, market.markPrice, priceDecimals);

  if (order.timeInForce === 'FOK') {
    return attachTpSl({
      instrumentId,
      side,
      price,
      quantity,
      timeInForce: PerpsTimeInForce.FOK,
      reduceOnly,
      clientOrderId: cloid,
    }, order, priceDecimals);
  }

  if (order.timeInForce === 'IOC') {
    return attachTpSl({
      instrumentId,
      side,
      price,
      quantity,
      timeInForce: PerpsTimeInForce.IOC,
      reduceOnly,
      clientOrderId: cloid,
    }, order, priceDecimals);
  }

  return attachTpSl({
    instrumentId,
    side,
    price,
    quantity,
    timeInForce: PerpsTimeInForce.GTC,
    postOnly: order.postOnly ?? false,
    reduceOnly,
    clientOrderId: cloid,
  }, order, priceDecimals);
}

function attachTpSl<T extends PlacePerpsOrderRequest>(
  base: T,
  order: PlaceOrderRequest,
  priceDecimals: number,
): T | import('@polymarket/client').PlacePerpsOrderWithTpSlRequest {
  // Trigger prices are quantized the same way; an unquantized trigger is
  // rejected on the same significant-figure rule as the entry price.
  const tp = order.takeProfitPrice != null && order.takeProfitPrice > 0
    ? { triggerPrice: formatPerpsDecimal(order.takeProfitPrice, priceDecimals) }
    : undefined;
  const sl = order.stopLossPrice != null && order.stopLossPrice > 0
    ? { triggerPrice: formatPerpsDecimal(order.stopLossPrice, priceDecimals) }
    : undefined;
  if (!tp && !sl) return base;
  if (tp && sl) return { ...base, takeProfit: tp, stopLoss: sl };
  if (tp) return { ...base, takeProfit: tp };
  return { ...base, stopLoss: sl! };
}

export function orderStatusMessage(status: string, filledQty: number, totalQty: number): string {
  const s = status.toLowerCase();
  const partial = filledQty > 0 && filledQty < totalQty;

  switch (s) {
    case 'filled':
      return `Filled ${filledQty} / ${totalQty}`;
    case 'partial':
      return `Partially filled ${filledQty} / ${totalQty}`;
    case 'accepted':
      return 'Accepted — awaiting risk checks';
    case 'open':
      return partial ? `Partial fill ${filledQty} / ${totalQty}, rest resting` : 'Order resting on book';

    case 'untriggered':
      return 'Waiting for trigger price';
    case 'armed':
      return 'Trigger armed';
    case 'triggered':
      return 'Triggered — working';

    case 'ioc_no_fill':
      return 'IOC: no fill';
    case 'fok_unfilled':
      return 'FOK: could not fill in full, canceled';
    case 'ioc_expired':
      return partial ? `Partial fill ${filledQty}, remainder canceled` : 'IOC expired';
    case 'stp_cancelled':
      return 'Self-trade prevention: canceled';
    case 'auto_cancelled':
      return 'Canceled by auto-cancel';
    case 'parent_cancelled':
      return 'Parent order canceled';
    case 'position_closed':
      return 'Position closed — order canceled';
    case 'position_flipped':
      return 'Position flipped — order canceled';
    case 'order_expired':
    case 'expired':
      return 'Order expired';
    case 'cancelled':
    case 'canceled':
      return 'Order canceled';

    case 'post_only_rejected':
      return 'Post-only rejected: would have crossed the book';
    case 'reduce_only_invalid':
      return 'Reduce-only rejected: would increase the position';
    case 'reduce_only_expired':
    case 'reduce_only_invalid_at_trigger':
      return 'Reduce-only no longer valid when triggered';
    case 'zero_quantity':
      return 'Rejected: zero quantity';
    case 'duplicate_order':
      return 'Rejected: duplicate client order id';
    case 'order_not_found':
      return 'Order not found';
    case 'rejected':
      return 'Order rejected';

    // Instrument delisting, added 2026-09-27.
    case 'instrument_close_only':
      return 'Instrument is close-only — orders that increase exposure are rejected';
    case 'instrument_settled':
      return 'Instrument settled — position closed at the 30-min index average';

    default:
      return status;
  }
}

export function validateOrderSize(
  size: number,
  instrument: Pick<PerpsInstrument, 'quantityDecimals' | 'minNotional'> | Market,
  price: number,
) {
  if (!Number.isFinite(size) || !Number.isFinite(price) || price <= 0) {
    throw new TradingError('Enter a valid size', 'VALIDATION');
  }
  if (size <= 0) throw new TradingError('Enter a valid size', 'VALIDATION');
  const minNotional = 'minNotional' in instrument && instrument.minNotional
    ? parseFloat(String(instrument.minNotional))
    : (instrument as Market).minOrderSize * price;
  const notional = size * price;
  if (notional < minNotional) {
    throw new TradingError(`Minimum notional is $${minNotional.toFixed(2)}`, 'VALIDATION');
  }
}

/** Current exposure the leverage check must account for, beyond this order. */
export interface ExposureContext {
  /** Signed size of the open position in this instrument; + is long. */
  positionSize: number;
  /** Absolute resting buy quantity in this instrument. */
  restingBuy: number;
  /** Absolute resting sell quantity in this instrument. */
  restingSell: number;
  /** Count of resting orders in this instrument, for `max_order_count`. */
  restingCount: number;
}

const EMPTY_EXPOSURE: ExposureContext = {
  positionSize: 0,
  restingBuy: 0,
  restingSell: 0,
  restingCount: 0,
};

/** Derive exposure for a market from the current positions and open orders. */
export function exposureFor(
  market: Market,
  positions: Position[],
  openOrders: Order[],
): ExposureContext {
  const position = positions.find((p) => p.marketId === market.id);
  const resting = openOrders.filter((o) => o.marketId === market.id);
  const remaining = (o: Order) => Math.max(0, o.size - o.filledSize);

  return {
    positionSize: position ? (position.side === 'long' ? position.size : -position.size) : 0,
    restingBuy: resting.filter((o) => o.side === 'buy').reduce((n, o) => n + remaining(o), 0),
    restingSell: resting.filter((o) => o.side === 'sell').reduce((n, o) => n + remaining(o), 0),
    restingCount: resting.length,
  };
}

/**
 * Pre-flight checks, mirroring the rejections the exchange would issue so the
 * user sees them inline instead of after a round trip.
 */
export function validateOrderPreTrade(
  order: PlaceOrderRequest,
  market: Market,
  wallet: Wallet | null,
  refPrice: number,
  exposure: ExposureContext = EMPTY_EXPOSURE,
) {
  if (!Number.isFinite(order.leverage) || order.leverage <= 0) {
    throw new TradingError('Leverage must be a positive finite number', 'VALIDATION');
  }
  if (order.type === 'limit' && order.price != null && !Number.isFinite(order.price)) {
    throw new TradingError('Enter a valid limit price', 'VALIDATION');
  }
  if (order.maxSlippagePct != null && (!Number.isFinite(order.maxSlippagePct) || order.maxSlippagePct < 0)) {
    throw new TradingError('Maximum slippage must be a non-negative finite number', 'VALIDATION');
  }
  if (!Number.isFinite(order.size) || order.size <= 0) {
    throw new TradingError('Enter a valid order size', 'VALIDATION');
  }
  // Validate the quantity and limit price that will actually be sent.
  const wireSize = Number(formatPerpsDecimal(order.size, market.quantityDecimals ?? 4, 'down'));
  const wirePrice = order.type === 'limit' && order.price != null && order.price > 0
    ? Number(formatLimitOrderPrice(order.side, order.price, market.priceDecimals ?? 2)) : refPrice;
  validateOrderSize(wireSize, market, wirePrice);

  if (market.settled) {
    throw new TradingError(`${market.symbol} has settled and no longer accepts orders`, 'VALIDATION');
  }

  const notional = order.size * refPrice;

  // Close-only: reduce-only trading continues, anything that increases
  // exposure is rejected with `instrument_close_only`.
  if (market.closeOnly && !order.reduceOnly) {
    throw new TradingError(
      `${market.symbol} is close-only — only reduce-only orders are accepted`,
      'VALIDATION',
    );
  }

  if (market.isolatedOnly && order.marginMode === 'cross') {
    throw new TradingError(`${market.symbol} supports isolated margin only`, 'VALIDATION');
  }

  if (market.maxOrderCount != null && exposure.restingCount >= market.maxOrderCount) {
    throw new TradingError(
      `Max ${market.maxOrderCount} resting orders per market — cancel one first`,
      'VALIDATION',
    );
  }

  // `max_market_notional` / `max_limit_notional`.
  const capCheck = checkNotionalCap(notional, order.type, market);
  if (!capCheck.ok) {
    throw new TradingError(
      `Max ${capCheck.kind} order notional for ${market.symbol} is $${capCheck.cap.toLocaleString()}`,
      'VALIDATION',
    );
  }

  // Leverage tiers are enforced against worst-case notional — position plus
  // resting orders on the heavier side — not this order alone.
  const signedDelta = order.side === 'buy' ? order.size : -order.size;
  const worstCase = worstCaseNotional(
    exposure.positionSize + signedDelta,
    exposure.restingBuy,
    exposure.restingSell,
    refPrice,
  );
  const levCheck = checkLeverage(order.leverage, worstCase, market);
  if (!levCheck.ok) {
    if (levCheck.reason === 'exceeds_instrument_max') {
      throw new TradingError(
        `Max leverage for ${market.symbol} is ${levCheck.permitted}x`,
        'VALIDATION',
      );
    }
    const ceiling = levCheck.notionalCeiling;
    throw new TradingError(
      `At $${Math.round(levCheck.notional).toLocaleString()} position size, ${market.symbol} allows `
      + `${levCheck.permitted}x — lower your leverage from ${order.leverage}x to continue`
      + (ceiling != null && Number.isFinite(ceiling)
        ? ` (${order.leverage}x is available below $${Math.round(ceiling).toLocaleString()})`
        : ''),
      'VALIDATION',
    );
  }

  if (order.postOnly && (order.type === 'market' || order.timeInForce !== 'GTC')) {
    throw new TradingError('Post-only applies to GTC limit orders', 'VALIDATION');
  }

  if (order.type === 'limit' && order.price != null && order.price <= 0) {
    throw new TradingError('Enter a valid limit price', 'VALIDATION');
  }

  // Quantizing must not round the size away entirely.
  if (quantize(order.size, market.quantityDecimals ?? 4, 'down') <= 0) {
    throw new TradingError(
      `Size is below the minimum increment for ${market.symbol}`,
      'VALIDATION',
    );
  }

  if (!order.reduceOnly && wallet) {
    const required = calcInitialMargin(notional, order.leverage);
    // `availableBalance` is the order-margin budget (equity - reserved IM),
    // NOT `withdrawable` — see portfolioToWallet.
    if (required > wallet.availableBalance) {
      throw new TradingError(
        `Insufficient margin — need $${required.toFixed(2)}, available $${wallet.availableBalance.toFixed(2)}`,
        'INSUFFICIENT_MARGIN',
      );
    }
  }
}
