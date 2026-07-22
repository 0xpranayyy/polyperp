import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { nanoid } from 'nanoid';
import type { WebSocket } from 'ws';
import { engine } from './engine/trading-engine';
import { eventBus } from './events/bus';
import { AuthService } from './services/auth/auth-service';
import { registerPerpsV1Routes } from './routes/perps-v1';
import { buildAuthMessage } from '@polyperp/shared';
import type { AssetClass, PlaceOrderRequest, SignupRequest, LoginRequest, CreateAlgoBotRequest } from '@polyperp/shared';

const PORT = Number(process.env.PORT ?? 4000);
const auth = new AuthService(engine.sqlite);

interface WsClient {
  socket: WebSocket;
  subscriptions: Set<string>;
  userId?: string;
}

const clients = new Map<WebSocket, WsClient>();

const app = Fastify({ logger: false });

function broadcast(channel: string, data: unknown, filter?: { market?: string; userId?: string }) {
  const msg = JSON.stringify({ channel, ...filter, data, ts: Date.now() });
  for (const client of clients.values()) {
    if (client.socket.readyState !== 1) continue;
    const key = filter?.market ? `${channel}.${filter.market}` : filter?.userId ? `${channel}.${filter.userId}` : channel;
    if (client.subscriptions.has(key) || client.subscriptions.has(channel) || client.subscriptions.has('*')) {
      client.socket.send(msg);
    }
  }
}

async function main() {
  await app.register(cors, { origin: true });
  await app.register(websocket);

  // Event bus → WebSocket fanout
  eventBus.on('trade.executed', (e) => {
    const trade = (e.payload as { trade: unknown }).trade;
    broadcast('trades', trade);
  });
  eventBus.on('fill.created', (e) => {
    const fill = (e.payload as { fill: { userId: string } }).fill;
    broadcast('fills', fill, { userId: fill.userId });
  });
  eventBus.on('order.updated', (e) => {
    const { order } = e.payload as { order: { userId: string } };
    broadcast('orders', order, { userId: order.userId });
  });
  eventBus.on('liquidation', (e) => broadcast('liquidations', e.payload));
  eventBus.on('oracle.tick', () => {
    for (const market of engine.getMarkets()) {
      broadcast('ticker', market, { market: market.symbol });
      broadcast('orderbook', engine.getOrderBook(market.id), { market: market.symbol });
    }
  });

  // HMAC auth middleware helper
  function authenticate(req: { headers: Record<string, string | string[] | undefined> }) {
    const authHeader = req.headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const user = auth.resolveToken(authHeader.slice(7));
      if (user) return user.id;
    }
    const apiKey = req.headers['poly-api-key'];
    if (typeof apiKey === 'string') {
      const user = engine.sqlite.getUserByApiKey(apiKey);
      if (user) return user.id;
    }
    return null;
  }

  app.get('/health', async () => ({
    status: 'ok',
    database: 'sqlite',
    sequence: engine.store.sequence,
    markets: engine.getMarkets().length,
    restingOrders: engine.store.restingOrders.length,
    insuranceFund: engine.store.insuranceFund.balance,
    ts: Date.now(),
  }));

  // ─── Auth ────────────────────────────────────────────────────
  app.get<{ Querystring: { address: string } }>('/auth/nonce', async (req, reply) => {
    const { address } = req.query;
    if (!address?.startsWith('0x')) return reply.status(400).send({ error: 'Invalid address' });
    const nonce = auth.createNonce(address);
    return { nonce, message: buildAuthMessage(nonce) };
  });

  app.post<{ Body: { address: string; signature: string; timestamp: number } }>(
    '/auth/wallet',
    async (req, reply) => {
      try {
        return auth.walletAuth(
          req.body.address,
          req.body.signature as `0x${string}`,
          req.body.timestamp,
        );
      } catch (e) {
        return reply.status(401).send({ error: e instanceof Error ? e.message : 'Wallet auth failed' });
      }
    },
  );

  app.post<{ Body: SignupRequest }>('/auth/signup', async (req, reply) => {
    try { return auth.signup(req.body); }
    catch (e) { return reply.status(400).send({ error: e instanceof Error ? e.message : 'Signup failed' }); }
  });

  app.post<{ Body: LoginRequest }>('/auth/login', async (req, reply) => {
    try {
      return auth.login(req.body);
    } catch (e) { return reply.status(401).send({ error: e instanceof Error ? e.message : 'Login failed' }); }
  });

  app.get('/auth/me', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return auth.getProfile(userId);
  });

  app.patch<{ Body: { displayName?: string; bio?: string; region?: string } }>('/auth/profile', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return auth.updateProfile(userId, req.body);
  });

  app.post<{ Body: { kycTier?: 0 | 1 | 2 } }>('/auth/onboarding/complete', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return auth.completeOnboarding(userId, req.body.kycTier ?? 1);
  });

  app.get('/auth/settings', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return auth.getSettings(userId);
  });

  app.patch<{ Body: Record<string, unknown> }>('/auth/settings', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return auth.updateSettings(userId, req.body as Parameters<typeof auth.updateSettings>[1]);
  });

  app.get('/portfolio/stats', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return auth.getPortfolioStats(userId);
  });

  // ─── Algo bots ───────────────────────────────────────────────
  app.get('/algo/bots', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return engine.sqlite.getAlgoBots(userId);
  });

  app.post<{ Body: CreateAlgoBotRequest }>('/algo/bots', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    const bot = {
      id: nanoid(), userId, name: req.body.name, type: req.body.type,
      marketId: req.body.marketId, config: req.body.config,
      status: 'paused' as const, pnl: 0,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    engine.sqlite.saveAlgoBot(bot);
    return bot;
  });

  app.delete<{ Params: { id: string } }>('/algo/bots/:id', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    engine.sqlite.deleteAlgoBot(req.params.id);
    return { success: true };
  });

  app.post<{ Params: { id: string }; Body: { status: 'active' | 'paused' | 'stopped' } }>(
    '/algo/bots/:id/status',
    async (req, reply) => {
      const userId = authenticate(req);
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
      const bots = engine.sqlite.getAlgoBots(userId);
      const bot = bots.find((b) => b.id === req.params.id);
      if (!bot) return reply.status(404).send({ error: 'Bot not found' });
      bot.status = req.body.status;
      bot.updatedAt = new Date().toISOString();
      engine.sqlite.saveAlgoBot(bot);
      return bot;
    },
  );

  // ─── Markets ─────────────────────────────────────────────────

  app.get<{ Querystring: { assetClass?: AssetClass } }>('/markets', async (req) =>
    engine.getMarkets(req.query.assetClass));

  app.get<{ Params: { id: string } }>('/markets/:id', async (req, reply) => {
    const market = engine.getMarket(req.params.id);
    if (!market) return reply.status(404).send({ error: 'Market not found' });
    return market;
  });

  app.get<{ Params: { id: string } }>('/markets/:id/orderbook', async (req) =>
    engine.getOrderBook(req.params.id));

  app.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
    '/markets/:id/trades',
    async (req) => engine.getTrades(req.params.id, Number(req.query.limit ?? 50)),
  );

  app.get<{ Params: { id: string } }>('/markets/:id/candles', async (req) =>
    engine.getCandles(req.params.id));

  app.get<{ Params: { id: string } }>('/funding/:id/history', async (req) =>
    engine.getFundingHistory(req.params.id));

  // legacy demo login removed — use POST /auth/signup or /auth/login

  app.get<{ Headers: { 'x-user-id'?: string } }>('/account/balance', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return engine.getWallet(userId);
  });

  app.get<{ Headers: { 'x-user-id'?: string } }>('/positions', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return engine.getPositions(userId);
  });

  app.get<{ Headers: { 'x-user-id'?: string } }>('/orders/open', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return engine.getOpenOrders(userId);
  });

  app.get<{ Headers: { 'x-user-id'?: string } }>('/orders', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return engine.getOrders(userId);
  });

  app.get<{ Headers: { 'x-user-id'?: string } }>('/fills', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return engine.getFills(userId);
  });

  app.get<{ Headers: { 'x-user-id'?: string } }>('/account/ledger', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return engine.getLedger(userId);
  });

  app.get<{ Headers: { 'x-user-id'?: string } }>('/liquidations', async (req, reply) => {
    const userId = authenticate(req);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    return engine.getLiquidations(userId);
  });

  app.post<{ Headers: { 'x-user-id'?: string }; Body: PlaceOrderRequest }>(
    '/orders',
    async (req, reply) => {
      const userId = authenticate(req);
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
      try {
        return await engine.placeOrder(userId, req.body);
      } catch (e) {
        return reply.status(400).send({ error: e instanceof Error ? e.message : 'Order rejected' });
      }
    },
  );

  app.delete<{ Params: { id: string }; Headers: { 'x-user-id'?: string } }>(
    '/orders/:id',
    async (req, reply) => {
      const userId = authenticate(req);
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
      const ok = engine.cancelOrder(userId, req.params.id);
      if (!ok) return reply.status(404).send({ error: 'Order not found' });
      return { success: true };
    },
  );

  app.post<{ Headers: { 'x-user-id'?: string }; Body: { positionId: string } }>(
    '/positions/close',
    async (req, reply) => {
      const userId = authenticate(req);
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
      try {
        return engine.closePosition(userId, req.body.positionId);
      } catch (e) {
        return reply.status(400).send({ error: e instanceof Error ? e.message : 'Close failed' });
      }
    },
  );

  app.post<{ Headers: { 'x-user-id'?: string }; Body: { amount: number } }>(
    '/account/deposit',
    async (req, reply) => {
      const userId = authenticate(req);
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
      try {
        return engine.deposit(userId, req.body.amount);
      } catch (e) {
        return reply.status(400).send({ error: e instanceof Error ? e.message : 'Deposit failed' });
      }
    },
  );

  app.post<{ Body: { txHash: string } }>(
    '/account/deposit/on-chain',
    async (req, reply) => {
      const userId = authenticate(req);
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
      if (!req.body.txHash?.startsWith('0x')) return reply.status(400).send({ error: 'Invalid txHash' });
      try {
        return await engine.depositFromChain(userId, req.body.txHash as `0x${string}`);
      } catch (e) {
        return reply.status(400).send({ error: e instanceof Error ? e.message : 'On-chain deposit failed' });
      }
    },
  );

  app.post<{ Headers: { 'x-user-id'?: string }; Body: { amount: number } }>(
    '/account/withdraw',
    async (req, reply) => {
      const userId = authenticate(req);
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
      try {
        return engine.withdraw(userId, req.body.amount);
      } catch (e) {
        return reply.status(400).send({ error: e instanceof Error ? e.message : 'Withdraw failed' });
      }
    },
  );

  app.get('/events', async (req) => {
    const since = Number((req.query as { since?: string }).since ?? 0);
    return eventBus.getLog(since);
  });

  app.get('/ws', { websocket: true }, (socket) => {
    const client: WsClient = { socket, subscriptions: new Set(['*']) };
    clients.set(socket, client);

    socket.on('close', () => clients.delete(socket));
    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.action === 'subscribe') {
          if (msg.channel === 'orderbook' && msg.market) client.subscriptions.add(`orderbook.${msg.market}`);
          if (msg.channel === 'ticker' && msg.market) client.subscriptions.add(`ticker.${msg.market}`);
          if (msg.channel === 'fills' && msg.user) { client.userId = msg.user; client.subscriptions.add(`fills.${msg.user}`); }
          if (msg.channel === 'orders' && msg.user) client.subscriptions.add(`orders.${msg.user}`);
          if (msg.channel === 'positions' && msg.user) client.subscriptions.add(`positions.${msg.user}`);

          if (msg.channel === 'orderbook' && msg.market) {
            const market = engine.getMarkets().find((m) => m.symbol === msg.market);
            if (market) socket.send(JSON.stringify({ channel: 'orderbook', market: msg.market, data: engine.getOrderBook(market.id) }));
          }
        }
      } catch { /* ignore */ }
    });
  });

  registerPerpsV1Routes(app, engine, auth, authenticate);

  await app.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`PerpMarket CLOB API → http://localhost:${PORT}`);
  console.log(`Polymarket-compatible API → http://localhost:${PORT}/v1/info/instruments`);
}

main().catch(console.error);
