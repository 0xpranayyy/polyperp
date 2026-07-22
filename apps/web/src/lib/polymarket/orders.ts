import {
  OrderSide,
  PerpsTimeInForce,
  type PerpsBook,
  type PerpsInstrument,
  type PlacePerpsOrderRequest,
} from '@polymarket/client';
import type { Market, PlaceOrderRequest, Wallet } from '@polyperp/shared';
import { calcInitialMargin } from '@polyperp/shared';
import { TradingError } from '@/lib/trading-errors';

/** Round to instrument decimal places (Polymarket docs: price/quantity use instrument decimals). */
export function formatPerpsDecimal(value: number, decimals: number): string {
  return value.toFixed(decimals);
}

/** 32-char lowercase hex client order id (docs: optional tracking id). */
export function newClientOrderId(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

/**
 * Aggressive limit price for IOC protection when book is available.
 * Falls back to mark price from ticker/market.
 */
export function aggressiveLimitPrice(
  side: 'buy' | 'sell',
  book: PerpsBook | null,
  markPrice: number,
  priceDecimals: number,
): string {
  if (book) {
    if (side === 'buy' && book.asks?.length) {
      const ask = parseFloat(String(book.asks[0].price));
      if (Number.isFinite(ask)) return formatPerpsDecimal(ask, priceDecimals);
    }
    if (side === 'sell' && book.bids?.length) {
      const bid = parseFloat(String(book.bids[0].price));
      if (Number.isFinite(bid)) return formatPerpsDecimal(bid, priceDecimals);
    }
  }
  return formatPerpsDecimal(markPrice, priceDecimals);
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
  const quantity = formatPerpsDecimal(order.size, qDecimals);
  const reduceOnly = order.reduceOnly ?? false;
  const cloid = clientOrderId ?? newClientOrderId();

  if (order.type === 'market') {
    return attachTpSl({
      instrumentId,
      side,
      quantity,
      timeInForce: PerpsTimeInForce.IOC,
      reduceOnly,
      clientOrderId: cloid,
    }, order, priceDecimals);
  }

  const price = order.price != null
    ? formatPerpsDecimal(order.price, priceDecimals)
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
  if (s === 'filled') return `Filled ${filledQty} / ${totalQty}`;
  if (s === 'open') return 'Order resting on book';
  if (s === 'ioc_no_fill') return 'IOC: no fill';
  if (s === 'ioc_expired') return filledQty > 0 ? `Partial fill ${filledQty}, remainder canceled` : 'IOC expired';
  if (s === 'stp_cancelled') return 'Self-trade prevention: canceled';
  if (s === 'cancelled' || s === 'canceled') return 'Order canceled';
  if (s === 'rejected') return 'Order rejected';
  return status;
}

export function validateOrderSize(size: number, instrument: Pick<PerpsInstrument, 'quantityDecimals' | 'minNotional'> | Market, price: number) {
  if (size <= 0) throw new TradingError('Enter a valid size', 'VALIDATION');
  const minNotional = 'minNotional' in instrument && instrument.minNotional
    ? parseFloat(String(instrument.minNotional))
    : (instrument as Market).minOrderSize * price;
  const notional = size * price;
  if (notional < minNotional) {
    throw new TradingError(`Minimum notional is $${minNotional.toFixed(2)}`, 'VALIDATION');
  }
}

/** Pre-flight checks before order hits the CLOB session. */
export function validateOrderPreTrade(
  order: PlaceOrderRequest,
  market: Market,
  wallet: Wallet | null,
  refPrice: number,
) {
  validateOrderSize(order.size, market, refPrice);

  if (order.leverage > market.maxLeverage) {
    throw new TradingError(`Max leverage for ${market.symbol} is ${market.maxLeverage}x`, 'VALIDATION');
  }

  if (order.postOnly && (order.type === 'market' || order.timeInForce !== 'GTC')) {
    throw new TradingError('Post-only applies to GTC limit orders', 'VALIDATION');
  }

  if (order.type === 'limit' && order.price != null && order.price <= 0) {
    throw new TradingError('Enter a valid limit price', 'VALIDATION');
  }

  if (!order.reduceOnly && wallet) {
    const notional = order.size * refPrice;
    const required = calcInitialMargin(notional, order.leverage);
    if (required > wallet.availableBalance) {
      throw new TradingError(
        `Insufficient margin — need $${required.toFixed(2)}, available $${wallet.availableBalance.toFixed(2)}`,
        'INSUFFICIENT_MARGIN',
      );
    }
  }
}
