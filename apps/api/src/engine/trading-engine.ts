import { nanoid } from 'nanoid';
import {
  INITIAL_MARKETS,
  SEED_PRICES,
  calcFundingPayment,
  FUNDING_INTERVAL_HOURS,
  roundToTick,
  verifyOrderSignature,
  DEFAULT_VAULT_ADDRESS,
  generateApiCredentials,
  type Market,
  type Order,
  type Position,
  type Fill,
  type Trade,
  type PlaceOrderRequest,
  type Candle,
  type AssetClass,
  type User,
  type Wallet,
  type LedgerEntry,
  type SettlementRecord,
  type LiquidationRecord,
  type FundingPayment,
} from '@polyperp/shared';
import { Persistence } from '../db/persistence';
import { eventBus } from '../events/bus';
import { ClobOrderBook } from '../services/clob/orderbook';
import { oracle } from '../services/oracle';
import { riskEngine } from '../services/risk/margin-engine';

export class TradingEngine {
  private db = new Persistence();
  private books = new Map<string, ClobOrderBook>();
  private timers: NodeJS.Timeout[] = [];

  constructor() {
    this.ensureMarkets();
    this.loadBooks();
    oracle.init(this.db.data.markets);
    this.startLoops();
    setImmediate(() => {
      if (this.db.data.restingOrders.length === 0) this.seedLiquidity();
    });
  }

  get sqlite() { return this.db.db; }

  get store() { return this.db.data; }

  private ensureMarkets(): void {
    if (this.db.data.markets.length === 0) {
      const nextFunding = new Date(Date.now() + FUNDING_INTERVAL_HOURS * 3600000).toISOString();
      this.db.data.markets = INITIAL_MARKETS.map((m) => {
        const seed = SEED_PRICES[m.id];
        return {
          ...m,
          indexPrice: seed,
          markPrice: seed,
          perpPrice: seed,
          fundingRate: 0.0001,
          nextFundingTime: nextFunding,
          change24h: 0,
          volume24h: 0,
          openInterest: 0,
        };
      });
      this.seedCandles();
      this.db.markDirty();
      this.db.flush();
    }
  }

  private seedCandles(): void {
    for (const m of this.db.data.markets) {
      this.db.data.candles[m.id] = [];
      let price = m.indexPrice;
      for (let i = 200; i >= 0; i--) {
        price *= 1 + (Math.random() - 0.5) * 0.003;
        this.db.data.candles[m.id].push({
          time: Date.now() - i * 3600000,
          open: price,
          high: price * 1.002,
          low: price * 0.998,
          close: price,
          volume: Math.random() * 500,
        });
      }
    }
  }

  private loadBooks(): void {
    for (const m of this.db.data.markets) {
      const resting = this.db.data.restingOrders.filter((o) => o.marketId === m.id);
      this.books.set(m.id, new ClobOrderBook(m.id, m.tickSize, resting));
    }
  }

  private persistBooks(): void {
    this.db.data.restingOrders = [];
    for (const book of this.books.values()) {
      this.db.data.restingOrders.push(...book.getRestingOrders());
    }
    this.db.markDirty();
    this.db.flush();
  }

  // ─── Queries ───────────────────────────────────────────────

  getMarkets(assetClass?: AssetClass): Market[] {
    return assetClass
      ? this.db.data.markets.filter((m) => m.assetClass === assetClass)
      : this.db.data.markets;
  }

  getMarket(id: string) { return this.db.data.markets.find((m) => m.id === id); }

  getOrderBook(marketId: string) {
    const book = this.books.get(marketId);
    if (!book) return null;
    const snap = book.getSnapshot();
    return { marketId, ...snap, timestamp: new Date().toISOString() };
  }

  getTrades(marketId: string, limit = 50) {
    return this.db.data.trades.filter((t) => t.marketId === marketId).slice(-limit).reverse();
  }

  getCandles(marketId: string) { return this.db.data.candles[marketId] ?? []; }

  getUser(id: string) { return this.db.data.users.find((u) => u.id === id); }

  getOrCreateUser(email: string, walletAddress?: string): User {
    let user = this.db.data.users.find((u) => u.email === email);
    if (!user) {
      const creds = generateApiCredentials();
      user = {
        id: nanoid(),
        email,
        walletAddress: walletAddress ?? `0x${nanoid(40)}`,
        proxyWalletAddress: `0x${nanoid(40)}`,
        kycTier: 1,
        region: 'US',
        onboardingComplete: true,
        apiKey: creds.apiKey,
        apiSecret: creds.apiSecret,
        createdAt: new Date().toISOString(),
      };
      this.db.data.users.push(user);
      this.db.db.createUser(user);
      const wallet: Wallet = {
        userId: user.id,
        balancePusd: email === 'mm@polyperp.io' || email === 'protocol@polyperp.io' ? 50_000_000 : 10000,
        availableBalance: email === 'mm@polyperp.io' || email === 'protocol@polyperp.io' ? 50_000_000 : 10000,
        marginUsed: 0,
        isolatedMargin: 0,
      };
      this.db.data.wallets.push(wallet);
      this.db.db.saveWallet(wallet);
      this.addLedger(user.id, 'deposit', email === 'mm@polyperp.io' || email === 'protocol@polyperp.io' ? 50_000_000 : 10000, undefined, 'Initial deposit');
      this.db.markDirty();
      this.db.flush();
    }
    return user;
  }

  getWallet(userId: string): Wallet {
    const w = this.db.data.wallets.find((w) => w.userId === userId);
    if (!w) throw new Error('Wallet not found');
    return w;
  }

  getPositions(userId: string): Position[] {
    return this.db.data.positions
      .filter((p) => p.userId === userId)
      .map((p) => {
        const m = this.getMarket(p.marketId)!;
        return riskEngine.enrichPosition(p, m);
      });
  }

  getOpenOrders(userId: string): Order[] {
    return this.db.data.orders.filter(
      (o) => o.userId === userId && (o.status === 'open' || o.status === 'partial'),
    );
  }

  getOrders(userId: string) { return this.db.data.orders.filter((o) => o.userId === userId); }
  getFills(userId: string) { return this.db.data.fills.filter((f) => f.userId === userId).slice(-100).reverse(); }
  getLedger(userId: string) { return this.db.data.ledger.filter((l) => l.userId === userId).reverse(); }
  getFundingHistory(marketId: string) { return this.db.data.fundingPayments.filter((f) => f.marketId === marketId).slice(-50).reverse(); }
  getLiquidations(userId?: string) {
    return userId
      ? this.db.data.liquidations.filter((l) => l.userId === userId)
      : this.db.data.liquidations.slice(-50);
  }

  // ─── Order lifecycle ───────────────────────────────────────

  async placeOrder(userId: string, req: PlaceOrderRequest): Promise<{ order: Order; fills: Fill[]; trades: Trade[] }> {
    const market = this.getMarket(req.marketId);
    if (!market) throw new Error('Market not found');

    if (!req.signature || !req.signedOrder) {
      throw new Error('Signed order required');
    }

    const user = this.getUser(userId);
    const vault = (process.env.VAULT_CONTRACT_ADDRESS as `0x${string}` | undefined) ?? DEFAULT_VAULT_ADDRESS;
    await verifyOrderSignature(
      req.signedOrder,
      req.signature as `0x${string}`,
      user?.walletAddress,
      vault,
    );

    // Ensure signed fields match request
    const p = req.signedOrder;
    if (p.marketId !== req.marketId || p.side !== req.side || p.type !== req.type) {
      throw new Error('Signed order fields mismatch');
    }
    if (Math.abs(parseFloat(p.size) - req.size) > market.minOrderSize * 0.01) {
      throw new Error('Signed size mismatch');
    }

    const validation = riskEngine.validateOrder(this.db.data, userId, req, market);
    if (!validation.ok) throw new Error(validation.error);

    // Taker delay (Polymarket-style)
    if (market.takerDelayMs > 0 && req.type === 'market') {
      await new Promise((r) => setTimeout(r, market.takerDelayMs));
      // Re-validate after delay
      const revalidation = riskEngine.validateOrder(this.db.data, userId, req, market);
      if (!revalidation.ok) throw new Error(revalidation.error);
    }

    const seq = this.db.nextSequence();
    const now = new Date().toISOString();
    const price = req.type === 'limit' && req.price
      ? roundToTick(req.price, market.tickSize)
      : req.side === 'buy'
        ? (this.books.get(req.marketId)?.getBestAsk() ?? market.markPrice) * 1.001
        : (this.books.get(req.marketId)?.getBestBid() ?? market.markPrice) * 0.999;

    const order: Order = {
      id: nanoid(),
      userId,
      marketId: req.marketId,
      side: req.side,
      type: req.type,
      price,
      size: req.size,
      filledSize: 0,
      leverage: req.leverage,
      marginMode: req.marginMode,
      timeInForce: req.timeInForce ?? 'GTC',
      postOnly: req.postOnly ?? false,
      reduceOnly: req.reduceOnly ?? false,
      status: 'pending',
      signature: req.signature,
      sequence: seq,
      createdAt: now,
      updatedAt: now,
    };

    if (validation.marginRequired > 0) {
      riskEngine.lockMargin(this.getWallet(userId), validation.marginRequired, req.marginMode);
    }

    eventBus.emit('order.received', { order });

    const book = this.books.get(req.marketId)!;
    const matchResult = book.match({
      id: order.id,
      userId,
      marketId: req.marketId,
      side: req.side,
      price,
      size: req.size,
      type: req.type,
      timeInForce: order.timeInForce,
      postOnly: order.postOnly,
      reduceOnly: order.reduceOnly,
      timestamp: Date.now(),
      sequence: seq,
    });

    const fills: Fill[] = [];
    const trades: Trade[] = [];

    for (const t of matchResult.trades) {
      const trade: Trade = { ...t, marketId: req.marketId };
      trades.push(trade);
      this.db.data.trades.push(trade);
      this.updateMarketFromTrade(req.marketId, t.price, t.size);
      this.queueSettlement(trade);
      eventBus.emit('trade.executed', { trade });
    }

    for (const f of matchResult.fills) {
      if (f.userId !== userId && !matchResult.trades.some((t) =>
        (f.side === 'buy' && t.buyUserId === f.userId) || (f.side === 'sell' && t.sellUserId === f.userId),
      )) continue;

      const fee = riskEngine.calcTradingFee(f.price * f.size, f.isMaker);
      const fill: Fill = {
        id: nanoid(),
        tradeId: matchResult.trades.find((t) =>
          (f.side === 'buy' && t.buyOrderId === f.orderId) || (f.side === 'sell' && t.sellOrderId === f.orderId),
        )?.id ?? '',
        orderId: f.orderId,
        userId: f.userId,
        marketId: req.marketId,
        side: f.side,
        price: f.price,
        size: f.size,
        fee,
        isMaker: f.isMaker,
        timestamp: new Date().toISOString(),
      };
      fills.push(fill);
      this.db.data.fills.push(fill);

      if (f.userId === userId) {
        order.filledSize += f.size;
        this.processFill(userId, req, f.price, f.size, validation.marginRequired, fee);
      } else {
        this.processCounterpartyFill(f.userId, req.marketId, f.side, f.price, f.size, fee);
      }
      eventBus.emit('fill.created', { fill });
    }

    // Protocol liquidity fill for unmatched market order remainder
    const remaining = req.size - order.filledSize;
    if (remaining > 0 && req.type === 'market' && !req.postOnly) {
      const protocolFill = await this.protocolFill(userId, req, order, remaining, market, validation.marginRequired);
      if (protocolFill) {
        fills.push(protocolFill.fill);
        trades.push(protocolFill.trade);
        order.filledSize += protocolFill.fill.size;
      }
    }

    order.status = order.filledSize >= order.size ? 'filled'
      : order.filledSize > 0 ? 'partial'
      : matchResult.restingAdded ? 'open'
      : 'cancelled';
    order.updatedAt = new Date().toISOString();
    this.db.data.orders.push(order);

    this.persistBooks();
    this.db.markDirty();
    this.db.flush();

    eventBus.emit('order.updated', { order, fills, trades });
    return { order, fills, trades };
  }

  cancelOrder(userId: string, orderId: string): boolean {
    const order = this.db.data.orders.find((o) => o.id === orderId && o.userId === userId);
    if (!order || order.status === 'filled' || order.status === 'cancelled') return false;

    const book = this.books.get(order.marketId);
    if (!book?.cancel(orderId)) return false;

    const unfilled = order.size - order.filledSize;
    const marginToRelease = order.reduceOnly ? 0 :
      (order.price * unfilled) / order.leverage;

    if (marginToRelease > 0) {
      riskEngine.releaseMargin(this.getWallet(userId), marginToRelease, order.marginMode);
    }

    order.status = 'cancelled';
    order.updatedAt = new Date().toISOString();
    this.persistBooks();
    this.db.markDirty();
    this.db.flush();
    eventBus.emit('order.cancelled', { order });
    return true;
  }

  async closePosition(userId: string, positionId: string): Promise<Position> {
    const pos = this.db.data.positions.find((p) => p.id === positionId && p.userId === userId);
    if (!pos) throw new Error('Position not found');

    const closeSide = pos.side === 'long' ? 'sell' : 'buy';
    await this.placeOrder(userId, {
      marketId: pos.marketId,
      side: closeSide,
      type: 'market',
      size: pos.size,
      leverage: pos.leverage,
      marginMode: pos.marginMode,
      reduceOnly: true,
    });

    const enriched = this.getPositions(userId).find((p) => p.id === positionId);
    if (enriched) return enriched;

    const closed = { ...pos };
    const idx = this.db.data.positions.findIndex((p) => p.id === positionId);
    if (idx >= 0) this.db.data.positions.splice(idx, 1);
    return closed;
  }

  deposit(userId: string, amount: number): Wallet {
    if (process.env.VAULT_CONTRACT_ADDRESS && process.env.ALLOW_OFFCHAIN_DEPOSIT !== 'true') {
      throw new Error('On-chain deposit required — submit vault transaction and call /account/deposit/on-chain');
    }
    const w = this.getWallet(userId);
    w.balancePusd += amount;
    w.availableBalance += amount;
    this.addLedger(userId, 'deposit', amount, undefined, 'Deposit');
    this.db.markDirty(); this.db.flush();
    return w;
  }

  async depositFromChain(userId: string, txHash: `0x${string}`): Promise<Wallet> {
    const vault = process.env.VAULT_CONTRACT_ADDRESS as `0x${string}` | undefined;
    if (!vault) throw new Error('Vault not configured');

    if (this.db.db.isDepositProcessed(txHash)) {
      throw new Error('Deposit already processed');
    }

    const user = this.getUser(userId);
    if (!user?.walletAddress?.startsWith('0x')) throw new Error('User has no wallet address');

    const { verifyVaultDeposit } = await import('../services/vault/on-chain');
    const { amount } = await verifyVaultDeposit(txHash, vault, user.walletAddress as `0x${string}`);

    this.db.db.recordProcessedDeposit(txHash, userId, amount);
    const w = this.getWallet(userId);
    w.balancePusd += amount;
    w.availableBalance += amount;
    this.addLedger(userId, 'deposit', amount, txHash, `On-chain deposit ${txHash.slice(0, 10)}…`);
    this.db.markDirty(); this.db.flush();
    return w;
  }

  withdraw(userId: string, amount: number): Wallet {
    const w = this.getWallet(userId);
    if (amount > w.availableBalance) throw new Error('Insufficient available balance');
    w.balancePusd -= amount;
    w.availableBalance -= amount;
    this.addLedger(userId, 'withdraw', -amount, undefined, 'Withdrawal');
    this.db.markDirty(); this.db.flush();
    return w;
  }

  private async protocolFill(
    userId: string,
    req: PlaceOrderRequest,
    order: Order,
    size: number,
    market: Market,
    marginLocked: number,
  ): Promise<{ fill: Fill; trade: Trade } | null> {
    const protocol = this.getOrCreateUser('protocol@polyperp.io');
    const fillPrice = req.side === 'buy'
      ? market.markPrice * 1.0005
      : market.markPrice * 0.9995;
    const seq = this.db.nextSequence();
    const tradeId = nanoid();
    const ts = new Date().toISOString();

    const trade: Trade = {
      id: tradeId,
      marketId: req.marketId,
      buyOrderId: req.side === 'buy' ? order.id : `protocol-${tradeId}`,
      sellOrderId: req.side === 'sell' ? order.id : `protocol-${tradeId}`,
      buyUserId: req.side === 'buy' ? userId : protocol.id,
      sellUserId: req.side === 'sell' ? userId : protocol.id,
      price: fillPrice,
      size,
      sequence: seq,
      timestamp: ts,
    };
    this.db.data.trades.push(trade);
    this.updateMarketFromTrade(req.marketId, fillPrice, size);
    this.queueSettlement(trade);

    const fee = riskEngine.calcTradingFee(fillPrice * size, false);
    const fill: Fill = {
      id: nanoid(),
      tradeId,
      orderId: order.id,
      userId,
      marketId: req.marketId,
      side: req.side,
      price: fillPrice,
      size,
      fee,
      isMaker: false,
      timestamp: ts,
    };
    this.db.data.fills.push(fill);
    this.processFill(userId, req, fillPrice, size, marginLocked, fee);
    eventBus.emit('trade.executed', { trade });
    eventBus.emit('fill.created', { fill });
    return { fill, trade };
  }

  // ─── Fill processing ─────────────────────────────────────────

  private processFill(
    userId: string,
    req: PlaceOrderRequest,
    fillPrice: number,
    fillSize: number,
    marginLocked: number,
    fee: number,
  ): void {
    const market = this.getMarket(req.marketId)!;
    const side = req.side === 'buy' ? 'long' as const : 'short' as const;
    const wallet = this.getWallet(userId);

    wallet.balancePusd -= fee;
    wallet.availableBalance -= fee;
    this.addLedger(userId, 'fee', -fee, undefined, 'Trading fee');

    const insuranceContrib = riskEngine.calcInsuranceContribution(fee);
    this.db.data.insuranceFund.balance += insuranceContrib;
    this.db.data.insuranceFund.totalContributions += insuranceContrib;

    if (req.reduceOnly) {
      this.reducePosition(userId, req.marketId, side === 'long' ? 'short' : 'long', fillSize, fillPrice);
      return;
    }

    const existing = this.db.data.positions.find(
      (p) => p.userId === userId && p.marketId === req.marketId && p.side === side && p.marginMode === req.marginMode,
    );

    const fillMargin = marginLocked * (fillSize / req.size);

    if (existing) {
      const totalNotional = existing.entryPrice * existing.size + fillPrice * fillSize;
      existing.size += fillSize;
      existing.entryPrice = totalNotional / existing.size;
      existing.margin += fillMargin;
      existing.leverage = req.leverage;
      existing.updatedAt = new Date().toISOString();
    } else {
      this.db.data.positions.push({
        id: nanoid(),
        userId,
        marketId: req.marketId,
        symbol: market.symbol,
        side,
        size: fillSize,
        entryPrice: fillPrice,
        markPrice: market.markPrice,
        leverage: req.leverage,
        marginMode: req.marginMode,
        margin: fillMargin,
        liquidationPrice: 0,
        unrealizedPnl: 0,
        realizedPnl: 0,
        fundingPaid: 0,
        updatedAt: new Date().toISOString(),
      });
    }

    market.openInterest += fillPrice * fillSize;
  }

  private processCounterpartyFill(
    userId: string,
    marketId: string,
    side: 'buy' | 'sell',
    price: number,
    size: number,
    fee: number,
  ): void {
    const wallet = this.getWallet(userId);
    wallet.balancePusd -= fee;
    wallet.availableBalance -= fee;
    this.addLedger(userId, 'fee', -fee, undefined, 'Trading fee (maker)');

    const posSide = side === 'buy' ? 'long' as const : 'short' as const;
    const existing = this.db.data.positions.find(
      (p) => p.userId === userId && p.marketId === marketId && p.side === posSide,
    );
    const market = this.getMarket(marketId)!;

    if (existing) {
      const totalNotional = existing.entryPrice * existing.size + price * size;
      existing.size += size;
      existing.entryPrice = totalNotional / existing.size;
      existing.updatedAt = new Date().toISOString();
    }
  }

  private reducePosition(
    userId: string,
    marketId: string,
    closingSide: 'long' | 'short',
    size: number,
    price: number,
  ): void {
    const pos = this.db.data.positions.find(
      (p) => p.userId === userId && p.marketId === marketId && p.side === closingSide,
    );
    if (!pos) return;

    const pnl = closingSide === 'long'
      ? (price - pos.entryPrice) * size
      : (pos.entryPrice - price) * size;

    const wallet = this.getWallet(userId);
    const marginRelease = pos.margin * (size / pos.size);
    wallet.balancePusd += pnl + marginRelease;
    wallet.availableBalance += pnl + marginRelease;
    wallet.marginUsed -= marginRelease;
    pos.realizedPnl += pnl;
    pos.margin -= marginRelease;
    pos.size -= size;

    this.addLedger(userId, 'pnl', pnl, pos.id, `Closed ${size} ${closingSide}`);

    if (pos.size <= 0.0000001) {
      this.db.data.positions = this.db.data.positions.filter((p) => p.id !== pos.id);
    }
  }

  // ─── Liquidation ─────────────────────────────────────────────

  private async runLiquidationCheck(): Promise<void> {
    for (const pos of [...this.db.data.positions]) {
      const market = this.getMarket(pos.marketId);
      if (!market) continue;

      const enriched = riskEngine.enrichPosition(pos, market);
      if (!riskEngine.isLiquidatable(enriched, market)) continue;

      await this.liquidatePosition(enriched, market);
    }
  }

  private async liquidatePosition(pos: Position, market: Market): Promise<void> {
    const closeSide = pos.side === 'long' ? 'sell' : 'buy';
    const notional = pos.size * market.markPrice;
    const penalty = riskEngine.calcLiquidationPenalty(notional);

    try {
      await this.placeOrder(pos.userId, {
        marketId: pos.marketId,
        side: closeSide,
        type: 'market',
        size: pos.size,
        leverage: pos.leverage,
        marginMode: pos.marginMode,
        reduceOnly: true,
      });
    } catch {
      // Hard liquidation — insurance fund
      const upnl = pos.unrealizedPnl;
      const shortfall = Math.max(0, -upnl - pos.margin);
      if (shortfall > 0) {
        if (this.db.data.insuranceFund.balance >= shortfall) {
          this.db.data.insuranceFund.balance -= shortfall;
          this.db.data.insuranceFund.totalPayouts += shortfall;
        } else {
          await this.runAdl(pos, market, shortfall);
        }
      }
    }

    const wallet = this.getWallet(pos.userId);
    wallet.balancePusd -= penalty;
    wallet.availableBalance -= penalty;
    this.db.data.insuranceFund.balance += penalty;

    const record: LiquidationRecord = {
      id: nanoid(),
      userId: pos.userId,
      positionId: pos.id,
      marketId: pos.marketId,
      type: 'soft',
      size: pos.size,
      price: market.markPrice,
      pnl: pos.unrealizedPnl,
      penalty,
      timestamp: new Date().toISOString(),
    };
    this.db.data.liquidations.push(record);
    this.addLedger(pos.userId, 'liquidation', pos.unrealizedPnl - penalty, pos.id, `Liquidated ${pos.symbol}`);
    eventBus.emit('liquidation', { record });
  }

  private async runAdl(liquidatedPos: Position, market: Market, shortfall: number): Promise<void> {
    const opposing = this.db.data.positions
      .filter((p) => p.marketId === market.id && p.side !== liquidatedPos.side && p.unrealizedPnl > 0)
      .sort((a, b) => b.unrealizedPnl - a.unrealizedPnl);

    let remaining = shortfall;
    for (const pos of opposing) {
      if (remaining <= 0) break;
      const enriched = riskEngine.enrichPosition(pos, market);
      const closeSize = Math.min(pos.size, pos.size * (remaining / (enriched.unrealizedPnl || 1)));
      try {
        await this.placeOrder(pos.userId, {
          marketId: pos.marketId,
          side: pos.side === 'long' ? 'sell' : 'buy',
          type: 'market',
          size: closeSize,
          leverage: pos.leverage,
          marginMode: pos.marginMode,
          reduceOnly: true,
        });
        remaining -= enriched.unrealizedPnl * (closeSize / pos.size);
        this.db.data.liquidations.push({
          id: nanoid(),
          userId: pos.userId,
          positionId: pos.id,
          marketId: pos.marketId,
          type: 'adl',
          size: closeSize,
          price: market.markPrice,
          pnl: -enriched.unrealizedPnl * (closeSize / pos.size),
          penalty: 0,
          timestamp: new Date().toISOString(),
        });
      } catch { /* skip */ }
    }
  }

  // ─── Funding ─────────────────────────────────────────────────

  private applyFunding(): void {
    const now = Date.now();
    for (const market of this.db.data.markets) {
      if (new Date(market.nextFundingTime).getTime() > now) continue;

      for (const pos of this.db.data.positions.filter((p) => p.marketId === market.id)) {
        const payment = calcFundingPayment(pos.size, market.markPrice, market.fundingRate, pos.side === 'long');
        pos.fundingPaid += payment;
        const wallet = this.getWallet(pos.userId);
        wallet.balancePusd += payment;
        wallet.availableBalance += payment;

        const fp: FundingPayment = {
          id: nanoid(),
          marketId: market.id,
          positionId: pos.id,
          userId: pos.userId,
          rate: market.fundingRate,
          amount: payment,
          timestamp: new Date().toISOString(),
        };
        this.db.data.fundingPayments.push(fp);
        this.addLedger(pos.userId, 'funding', payment, pos.id, `Funding ${market.symbol}`);
      }

      market.nextFundingTime = new Date(now + FUNDING_INTERVAL_HOURS * 3600000).toISOString();
      eventBus.emit('funding.applied', { marketId: market.id, rate: market.fundingRate });
    }
  }

  // ─── Settlement ────────────────────────────────────────────

  private queueSettlement(trade: Trade): void {
    const record: SettlementRecord = {
      id: nanoid(),
      tradeId: trade.id,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.db.data.settlements.push(record);

    // Simulate on-chain settlement (Polygon checkpoint)
    setTimeout(() => {
      record.status = 'submitted';
      setTimeout(() => {
        record.status = 'confirmed';
        record.txHash = `0x${nanoid(64)}`;
        record.confirmedAt = new Date().toISOString();
        eventBus.emit('settlement.confirmed', { record, trade });
        this.db.markDirty();
        this.db.flush();
      }, 500);
    }, 100);
  }

  // ─── Helpers ─────────────────────────────────────────────────

  private updateMarketFromTrade(marketId: string, price: number, size: number): void {
    const market = this.getMarket(marketId);
    if (!market) return;
    market.perpPrice = price;
    market.volume24h += price * size;
    const book = this.books.get(marketId);
    const mid = book?.getMidPrice() ?? price;
    void oracle.updateMarket(market, mid).then((updated) => Object.assign(market, updated));
    this.appendCandle(marketId, price, size);
  }

  private appendCandle(marketId: string, price: number, size: number): void {
    if (!this.db.data.candles[marketId]) this.db.data.candles[marketId] = [];
    const candles = this.db.data.candles[marketId];
    const now = Math.floor(Date.now() / 3600000) * 3600000;
    const last = candles[candles.length - 1];
    if (last && last.time === now) {
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
      last.close = price;
      last.volume += size;
    } else {
      candles.push({ time: now, open: price, high: price, low: price, close: price, volume: size });
      if (candles.length > 1000) candles.shift();
    }
  }

  private addLedger(userId: string, type: LedgerEntry['type'], amount: number, refId: string | undefined, desc: string): void {
    this.db.data.ledger.push({
      id: nanoid(), userId, type, amount, refId,
      timestamp: new Date().toISOString(), description: desc,
    });
  }

  private async seedLiquidity(): Promise<void> {
    const mm = this.getOrCreateUser('mm@polyperp.io');
    const w = this.getWallet(mm.id);
    if (w.balancePusd < 1_000_000) {
      w.balancePusd = 50_000_000;
      w.availableBalance = 50_000_000;
    }
    for (const market of this.db.data.markets) {
      const mid = market.markPrice;
      for (let i = 1; i <= 8; i++) {
        try {
          await this.placeOrder(mm.id, {
            marketId: market.id, side: 'buy', type: 'limit',
            price: roundToTick(mid * (1 - 0.0003 * i), market.tickSize), size: 0.05 + i * 0.02,
            leverage: 1, marginMode: 'isolated', postOnly: true,
          });
          await this.placeOrder(mm.id, {
            marketId: market.id, side: 'sell', type: 'limit',
            price: roundToTick(mid * (1 + 0.0003 * i), market.tickSize), size: 0.05 + i * 0.02,
            leverage: 1, marginMode: 'isolated', postOnly: true,
          });
        } catch { /* ignore */ }
      }
    }
    this.persistBooks();
    this.db.markDirty();
    this.db.flush();
    console.log(`[CLOB] Seeded ${this.db.data.restingOrders.length} resting orders across ${this.db.data.markets.length} markets`);
  }

  private startLoops(): void {
    // Oracle + mark price update
    this.timers.push(setInterval(() => {
      void (async () => {
        for (const market of this.db.data.markets) {
          const book = this.books.get(market.id);
          const mid = book?.getMidPrice() ?? market.perpPrice;
          const updated = await oracle.updateMarket(market, mid);
          Object.assign(market, updated);
        }
        this.db.markDirty();
        this.db.flush();
        eventBus.emit('oracle.tick', { markets: this.db.data.markets });
      })();
    }, 2000));

    // Liquidation check (uses index/mark price)
    this.timers.push(setInterval(() => { void this.runLiquidationCheck(); }, 3000));

    // Funding
    this.timers.push(setInterval(() => {
      this.applyFunding();
      this.db.markDirty();
      this.db.flush();
    }, 30000));

    // Auto-flush
    this.timers.push(setInterval(() => this.db.flush(), 5000));
  }
}

export const engine = new TradingEngine();
