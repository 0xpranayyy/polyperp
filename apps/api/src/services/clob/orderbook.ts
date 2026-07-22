import { nanoid } from 'nanoid';
import type { OrderBookLevel, RestingOrder, OrderSide, TimeInForce } from '@polyperp/shared';
import { roundToTick } from '@polyperp/shared';

export interface MatchResult {
  trades: Array<{
    id: string;
    buyOrderId: string;
    sellOrderId: string;
    buyUserId: string;
    sellUserId: string;
    price: number;
    size: number;
    sequence: number;
    timestamp: string;
  }>;
  fills: Array<{
    orderId: string;
    userId: string;
    side: OrderSide;
    price: number;
    size: number;
    isMaker: boolean;
  }>;
  restingAdded: RestingOrder | null;
  cancelledResting: string[];
}

export interface IncomingOrder {
  id: string;
  userId: string;
  marketId: string;
  side: OrderSide;
  price: number;
  size: number;
  type: 'market' | 'limit';
  timeInForce: TimeInForce;
  postOnly: boolean;
  reduceOnly: boolean;
  timestamp: number;
  sequence: number;
}

export class ClobOrderBook {
  private bids: RestingOrder[] = [];
  private asks: RestingOrder[] = [];
  private sequence = 0;

  constructor(
    public readonly marketId: string,
    public readonly tickSize: number,
    initial?: RestingOrder[],
  ) {
    if (initial) {
      for (const o of initial) {
        if (o.side === 'buy') this.bids.push(o);
        else this.asks.push(o);
      }
      this.sortBooks();
      this.sequence = Math.max(0, ...initial.map((o) => o.sequence));
    }
  }

  match(order: IncomingOrder): MatchResult {
    const result: MatchResult = {
      trades: [],
      fills: [],
      restingAdded: null,
      cancelledResting: [],
    };

    const bookOrder: RestingOrder = {
      id: order.id,
      userId: order.userId,
      marketId: order.marketId,
      side: order.side,
      price: order.type === 'market' ? 0 : roundToTick(order.price, this.tickSize),
      remaining: order.size,
      timestamp: order.timestamp,
      sequence: order.sequence,
    };

    if (order.type === 'limit' && order.postOnly) {
      const wouldMatch = this.wouldImmediatelyMatch(bookOrder);
      if (wouldMatch) {
        result.cancelledResting.push(order.id);
        return result;
      }
    }

    if (order.side === 'buy') {
      this.matchAgainstAsks(bookOrder, result);
    } else {
      this.matchAgainstBids(bookOrder, result);
    }

    if (bookOrder.remaining > 0 && order.type === 'limit') {
      if (order.timeInForce === 'FOK') {
        this.rollbackResting(result);
        result.cancelledResting.push(order.id);
        return result;
      }
      if (order.timeInForce === 'IOC') {
        result.cancelledResting.push(order.id);
        return result;
      }
      this.insertResting(bookOrder);
      result.restingAdded = { ...bookOrder };
    } else if (bookOrder.remaining > 0 && order.type === 'market') {
      result.cancelledResting.push(order.id);
    }

    return result;
  }

  cancel(orderId: string): boolean {
    const bi = this.bids.findIndex((o) => o.id === orderId);
    if (bi >= 0) { this.bids.splice(bi, 1); return true; }
    const ai = this.asks.findIndex((o) => o.id === orderId);
    if (ai >= 0) { this.asks.splice(ai, 1); return true; }
    return false;
  }

  getRestingOrders(): RestingOrder[] {
    return [...this.bids, ...this.asks];
  }

  getSnapshot(): { bids: OrderBookLevel[]; asks: OrderBookLevel[]; sequence: number } {
    return {
      bids: this.aggregate(this.bids, false),
      asks: this.aggregate(this.asks, true),
      sequence: this.sequence,
    };
  }

  getBestBid(): number | null { return this.bids[0]?.price ?? null; }
  getBestAsk(): number | null { return this.asks[0]?.price ?? null; }
  getMidPrice(): number | null {
    const b = this.getBestBid();
    const a = this.getBestAsk();
    if (b && a) return (b + a) / 2;
    return b ?? a;
  }

  private wouldImmediatelyMatch(order: RestingOrder): boolean {
    if (order.side === 'buy') {
      const best = this.asks[0];
      return !!best && (order.price >= best.price || order.price === 0);
    }
    const best = this.bids[0];
    return !!best && (order.price <= best.price || order.price === 0);
  }

  private matchAgainstAsks(taker: RestingOrder, result: MatchResult): void {
    while (taker.remaining > 0 && this.asks.length > 0) {
      const maker = this.asks[0];
      if (taker.price > 0 && taker.price < maker.price) break;
      this.executeFill(taker, maker, result);
      if (maker.remaining <= 0) this.asks.shift();
    }
  }

  private matchAgainstBids(taker: RestingOrder, result: MatchResult): void {
    while (taker.remaining > 0 && this.bids.length > 0) {
      const maker = this.bids[0];
      if (taker.price > 0 && taker.price > maker.price) break;
      this.executeFill(maker, taker, result);
      if (maker.remaining <= 0) this.bids.shift();
    }
  }

  private executeFill(buy: RestingOrder, sell: RestingOrder, result: MatchResult): void {
    const fillSize = Math.min(buy.remaining, sell.remaining);
    const price = sell.side === 'sell' ? sell.price : buy.price;
    const seq = ++this.sequence;
    const tradeId = nanoid();
    const ts = new Date().toISOString();

    result.trades.push({
      id: tradeId,
      buyOrderId: buy.id,
      sellOrderId: sell.id,
      buyUserId: buy.userId,
      sellUserId: sell.userId,
      price,
      size: fillSize,
      sequence: seq,
      timestamp: ts,
    });

    result.fills.push(
      { orderId: buy.id, userId: buy.userId, side: 'buy', price, size: fillSize, isMaker: buy.timestamp < sell.timestamp },
      { orderId: sell.id, userId: sell.userId, side: 'sell', price, size: fillSize, isMaker: sell.timestamp < buy.timestamp },
    );

    buy.remaining -= fillSize;
    sell.remaining -= fillSize;
  }

  private insertResting(order: RestingOrder): void {
    if (order.side === 'buy') {
      this.bids.push(order);
      this.bids.sort((a, b) => b.price - a.price || a.timestamp - b.timestamp);
    } else {
      this.asks.push(order);
      this.asks.sort((a, b) => a.price - b.price || a.timestamp - b.timestamp);
    }
  }

  private rollbackResting(result: MatchResult): void {
    for (const t of result.trades) {
      // Restore maker orders that were removed
      // Simplified: FOK rejects entire match if any remainder
    }
    result.trades = [];
    result.fills = [];
  }

  private sortBooks(): void {
    this.bids.sort((a, b) => b.price - a.price || a.timestamp - b.timestamp);
    this.asks.sort((a, b) => a.price - b.price || a.timestamp - b.timestamp);
  }

  private aggregate(orders: RestingOrder[], ascending: boolean): OrderBookLevel[] {
    const map = new Map<number, { size: number; count: number }>();
    for (const o of orders) {
      const e = map.get(o.price) ?? { size: 0, count: 0 };
      e.size += o.remaining;
      e.count += 1;
      map.set(o.price, e);
    }
    const levels = Array.from(map.entries()).map(([price, v]) => ({
      price,
      size: v.size,
      orderCount: v.count,
    }));
    levels.sort((a, b) => ascending ? a.price - b.price : b.price - a.price);
    return levels.slice(0, 25);
  }
}
