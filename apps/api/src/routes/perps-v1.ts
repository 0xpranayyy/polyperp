import type { FastifyInstance } from 'fastify';
import { INITIAL_MARKETS } from '@polyperp/shared';
import type { Market, Order, PlaceOrderRequest } from '@polyperp/shared';
import type { TradingEngine } from '../engine/trading-engine';
import type { AuthService } from '../services/auth/auth-service';

const INSTRUMENT_IDS = new Map(INITIAL_MARKETS.map((m, i) => [m.id, i + 1]));
const ID_TO_MARKET = new Map(INITIAL_MARKETS.map((m, i) => [i + 1, m.id]));

function resolveInstrumentId(query: { instrument_id?: string | number }): number | null {
  if (query.instrument_id === undefined) return null;
  const id = Number(query.instrument_id);
  return Number.isFinite(id) && ID_TO_MARKET.has(id) ? id : null;
}

function marketToInstrument(m: Market, instrumentId: number) {
  return {
    instrument_id: instrumentId,
    symbol: m.symbol,
    name: m.name,
    instrument_type: 'perpetual',
    category: m.assetClass,
    quote_asset: 'pUSD',
    base_asset: m.symbol.replace('-PERP', ''),
    tick_size: String(m.tickSize),
    min_order_size: String(m.minOrderSize),
    max_leverage: m.maxLeverage,
    maintenance_margin_pct: m.maintenanceMarginPct,
    initial_margin_pct: m.initialMarginPct,
    taker_delay_ms: m.takerDelayMs,
  };
}

function marketToTicker(m: Market, instrumentId: number) {
  const mid = (m.markPrice + m.indexPrice) / 2;
  return {
    instrument_id: instrumentId,
    symbol: m.symbol,
    index_price: String(m.indexPrice),
    mark_price: String(m.markPrice),
    last_price: String(m.perpPrice),
    mid_price: String(mid),
    open_interest: String(m.openInterest),
    funding_rate: String(m.fundingRate),
    next_funding: m.nextFundingTime,
    change_24h: String(m.change24h),
    volume_24h: String(m.volume24h),
  };
}

function polyAuth(
  req: { headers: Record<string, string | string[] | undefined> },
  authenticate: (req: { headers: Record<string, string | string[] | undefined> }) => string | null,
  engine: TradingEngine,
): string | null {
  const userId = authenticate(req);
  if (userId) return userId;

  const apiKey = req.headers['poly-api-key'] ?? req.headers['polymarket-proxy'];
  if (typeof apiKey === 'string') {
    const user = engine.sqlite.getUserByApiKey(apiKey);
    if (user) return user.id;
  }
  return null;
}

export function registerPerpsV1Routes(
  app: FastifyInstance,
  engine: TradingEngine,
  auth: AuthService,
  authenticate: (req: { headers: Record<string, string | string[] | undefined> }) => string | null,
) {
  app.get<{ Querystring: { instrument_id?: string; instrument_type?: string; category?: string } }>(
    '/v1/info/instruments',
    async (req) => {
      let markets = engine.getMarkets();
      if (req.query.category) {
        markets = markets.filter((m) => m.assetClass === req.query.category);
      }
      const filterId = resolveInstrumentId(req.query);
      if (filterId) markets = markets.filter((m) => INSTRUMENT_IDS.get(m.id) === filterId);
      return markets.map((m) => marketToInstrument(m, INSTRUMENT_IDS.get(m.id)!));
    },
  );

  app.get<{ Querystring: { instrument_id?: string } }>('/v1/info/tickers', async (req) => {
    let markets = engine.getMarkets();
    const filterId = resolveInstrumentId(req.query);
    if (filterId) markets = markets.filter((m) => INSTRUMENT_IDS.get(m.id) === filterId);
    return markets.map((m) => marketToTicker(m, INSTRUMENT_IDS.get(m.id)!));
  });

  app.get<{ Querystring: { instrument_id: string; depth?: string } }>('/v1/info/book', async (req, reply) => {
    const instrumentId = resolveInstrumentId(req.query);
    if (!instrumentId) return reply.status(400).send({ error: 'instrument_id required' });
    const marketId = ID_TO_MARKET.get(instrumentId)!;
    const book = engine.getOrderBook(marketId);
    if (!book) return reply.status(404).send({ error: 'Book not found' });
    const depth = Math.min(Number(req.query.depth ?? 100), 1000);
    return {
      instrument_id: instrumentId,
      bids: book.bids.slice(0, depth).map((l) => [String(l.price), String(l.size)]),
      asks: book.asks.slice(0, depth).map((l) => [String(l.price), String(l.size)]),
      timestamp: book.timestamp,
      sequence: engine.store.sequence,
    };
  });

  app.get<{ Querystring: { instrument_id: string; interval?: string; start_time?: string; end_time?: string } }>(
    '/v1/info/klines',
    async (req, reply) => {
      const instrumentId = resolveInstrumentId(req.query);
      if (!instrumentId) return reply.status(400).send({ error: 'instrument_id required' });
      const marketId = ID_TO_MARKET.get(instrumentId)!;
      const candles = engine.getCandles(marketId);
      return candles.map((c) => ({
        instrument_id: instrumentId,
        time: c.time,
        open: String(c.open),
        high: String(c.high),
        low: String(c.low),
        close: String(c.close),
        volume: String(c.volume),
      }));
    },
  );

  app.get<{ Querystring: { instrument_id: string; limit?: string } }>('/v1/info/trades', async (req, reply) => {
    const instrumentId = resolveInstrumentId(req.query);
    if (!instrumentId) return reply.status(400).send({ error: 'instrument_id required' });
    const marketId = ID_TO_MARKET.get(instrumentId)!;
    const trades = engine.getTrades(marketId, Number(req.query.limit ?? 50));
    return trades.map((t) => ({
      instrument_id: instrumentId,
      trade_id: t.id,
      price: String(t.price),
      size: String(t.size),
      timestamp: t.timestamp,
    }));
  });

  app.get<{ Querystring: { instrument_id: string } }>('/v1/info/funding', async (req, reply) => {
    const instrumentId = resolveInstrumentId(req.query);
    if (!instrumentId) return reply.status(400).send({ error: 'instrument_id required' });
    const marketId = ID_TO_MARKET.get(instrumentId)!;
    const history = engine.getFundingHistory(marketId);
    return history.map((f) => ({
      instrument_id: instrumentId,
      rate: String(f.rate),
      amount: String(f.amount),
      timestamp: f.timestamp,
    }));
  });

  app.get('/v1/account/balances', async (req, reply) => {
    const userId = polyAuth(req, authenticate, engine);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    const w = engine.getWallet(userId);
    if (!w) return reply.status(404).send({ error: 'Wallet not found' });
    return [{
      asset: 'pUSD',
      total: String(w.balancePusd),
      available: String(w.availableBalance),
      margin_used: String(w.marginUsed),
    }];
  });

  app.get('/v1/account/portfolio', async (req, reply) => {
    const userId = polyAuth(req, authenticate, engine);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return auth.getPortfolioStats(userId);
  });

  app.get<{ Querystring: { instrument_id?: string } }>('/v1/account/open-orders', async (req, reply) => {
    const userId = polyAuth(req, authenticate, engine);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    let orders = engine.getOpenOrders(userId);
    const filterId = resolveInstrumentId(req.query);
    if (filterId) {
      const marketId = ID_TO_MARKET.get(filterId)!;
      orders = orders.filter((o) => o.marketId === marketId);
    }
    return orders.map((o) => orderToPoly(o, INSTRUMENT_IDS.get(o.marketId)!));
  });

  app.get<{ Querystring: { instrument_id?: string } }>('/v1/account/fills', async (req, reply) => {
    const userId = polyAuth(req, authenticate, engine);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    let fills = engine.getFills(userId);
    const filterId = resolveInstrumentId(req.query);
    if (filterId) {
      const marketId = ID_TO_MARKET.get(filterId)!;
      fills = fills.filter((f) => f.marketId === marketId);
    }
    return fills.map((f) => ({
      instrument_id: INSTRUMENT_IDS.get(f.marketId),
      fill_id: f.id,
      order_id: f.orderId,
      side: f.side,
      price: String(f.price),
      size: String(f.size),
      fee: String(f.fee),
      is_maker: f.isMaker,
      timestamp: f.timestamp,
    }));
  });

  app.post<{ Body: PlaceOrderRequest }>('/v1/trade/orders', async (req, reply) => {
    const userId = polyAuth(req, authenticate, engine);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    try {
      const result = await engine.placeOrder(userId, req.body);
      return {
        order_id: result.order.id,
        status: result.order.status,
        fills: result.fills.length,
      };
    } catch (e) {
      return reply.status(400).send({ error: e instanceof Error ? e.message : 'Order rejected' });
    }
  });
}

function orderToPoly(o: Order, instrumentId: number) {
  return {
    order_id: o.id,
    instrument_id: instrumentId,
    side: o.side,
    type: o.type,
    price: String(o.price),
    size: String(o.size),
    filled_size: String(o.filledSize),
    status: o.status,
    reduce_only: o.reduceOnly,
    created_at: o.createdAt,
  };
}

export { INSTRUMENT_IDS, ID_TO_MARKET };
