import Database from 'better-sqlite3';
import { readFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { nanoid } from 'nanoid';
import {
  INITIAL_MARKETS, SEED_PRICES, FUNDING_INTERVAL_HOURS,
  generateApiCredentials,
  type User, type Wallet, type Market, type Order, type Position,
  type Trade, type Fill, type LedgerEntry, type RestingOrder,
  type Candle, type SettlementRecord, type FundingPayment,
  type LiquidationRecord, type InsuranceFund, type UserSettings,
  type UserProfile, type AlgoBot,
} from '@polyperp/shared';

const DATA_DIR = join(process.cwd(), 'data');
const DB_PATH = join(DATA_DIR, 'polyperp.db');

const DEFAULT_SETTINGS: UserSettings = {
  defaultLeverage: 5,
  defaultMarginMode: 'isolated',
  notifications: { priceAlerts: true, liquidationWarnings: true, fillNotifications: true, fundingReminders: false, sounds: true },
  trading: { confirmOrders: true, showPnlInHeader: true, chartInterval: '1h', maxSlippagePct: 1, autoCancel: false },
  display: { compactMode: false, showFundingOverlay: true },
};

export interface PersistedStore {
  version: number;
  sequence: number;
  users: User[];
  wallets: Wallet[];
  orders: Order[];
  positions: Position[];
  trades: Trade[];
  fills: Fill[];
  ledger: LedgerEntry[];
  markets: Market[];
  candles: Record<string, Candle[]>;
  restingOrders: RestingOrder[];
  settlements: SettlementRecord[];
  insuranceFund: InsuranceFund;
  fundingPayments: FundingPayment[];
  liquidations: LiquidationRecord[];
}

export class SqliteStore {
  private db: Database.Database;
  private _sequence = 0;
  private _insuranceFund: InsuranceFund = { balance: 100000, totalContributions: 100000, totalPayouts: 0 };

  constructor() {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    this.db = new Database(DB_PATH);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    const schema = readFileSync(join(process.cwd(), 'src/db/schema.sql'), 'utf-8');
    this.db.exec(schema);
    const seq = this.db.prepare("SELECT value FROM meta WHERE key = 'sequence'").get() as { value: string } | undefined;
    this._sequence = seq ? Number(seq.value) : 0;
    const ins = this.db.prepare("SELECT value FROM meta WHERE key = 'insurance_fund'").get() as { value: string } | undefined;
    if (ins) this._insuranceFund = JSON.parse(ins.value);
  }

  get sequence() { return this._sequence; }

  nextSequence(): number {
    this._sequence++;
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('sequence', ?)").run(String(this._sequence));
    return this._sequence;
  }

  get insuranceFund() { return this._insuranceFund; }

  setInsuranceFund(fund: InsuranceFund) {
    this._insuranceFund = fund;
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('insurance_fund', ?)").run(JSON.stringify(fund));
  }

  // ─── Users ───────────────────────────────────────────────────

  getUserById(id: string): User | undefined {
    const r = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.rowToUser(r) : undefined;
  }

  getUserByEmail(email: string): User | undefined {
    const r = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as Record<string, unknown> | undefined;
    return r ? this.rowToUser(r) : undefined;
  }

  getUserByWalletAddress(address: string): User | undefined {
    const r = this.db.prepare('SELECT * FROM users WHERE LOWER(wallet_address) = LOWER(?)').get(address) as Record<string, unknown> | undefined;
    return r ? this.rowToUser(r) : undefined;
  }

  getUserByApiKey(apiKey: string): User | undefined {
    const r = this.db.prepare('SELECT * FROM users WHERE api_key = ?').get(apiKey) as Record<string, unknown> | undefined;
    return r ? this.rowToUser(r) : undefined;
  }

  getUsers(): User[] {
    return (this.db.prepare('SELECT * FROM users').all() as Record<string, unknown>[]).map(this.rowToUser);
  }

  createUser(user: User, passwordHash?: string): void {
    this.db.prepare(`
      INSERT INTO users (id, email, password_hash, display_name, bio, avatar_url, wallet_address, proxy_wallet_address,
        kyc_tier, region, onboarding_complete, api_key, api_secret, settings_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      user.id, user.email, passwordHash ?? null, user.displayName ?? null, user.bio ?? null,
      user.avatarUrl ?? null, user.walletAddress, user.proxyWalletAddress,
      user.kycTier, user.region, user.onboardingComplete ? 1 : 0,
      user.apiKey ?? null, user.apiSecret ?? null, JSON.stringify(DEFAULT_SETTINGS), user.createdAt,
    );
  }

  updateUser(id: string, patch: Partial<User>): void {
    const u = this.getUserById(id);
    if (!u) return;
    const merged = { ...u, ...patch };
    this.db.prepare(`
      UPDATE users SET display_name=?, bio=?, avatar_url=?, kyc_tier=?, region=?, onboarding_complete=?, settings_json=?
      WHERE id=?
    `).run(
      merged.displayName ?? null, merged.bio ?? null, merged.avatarUrl ?? null,
      merged.kycTier, merged.region, merged.onboardingComplete ? 1 : 0,
      JSON.stringify(this.getUserSettings(id)), id,
    );
  }

  getUserSettings(userId: string): UserSettings {
    const r = this.db.prepare('SELECT settings_json FROM users WHERE id = ?').get(userId) as { settings_json: string } | undefined;
    if (!r) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(r.settings_json) };
  }

  setUserSettings(userId: string, settings: UserSettings): void {
    this.db.prepare('UPDATE users SET settings_json = ? WHERE id = ?').run(JSON.stringify(settings), userId);
  }

  toProfile(user: User): UserProfile {
    return {
      id: user.id, email: user.email,
      displayName: user.displayName ?? user.email.split('@')[0],
      bio: user.bio, avatarUrl: user.avatarUrl,
      walletAddress: user.walletAddress, proxyWalletAddress: user.proxyWalletAddress,
      kycTier: user.kycTier, region: user.region,
      onboardingComplete: user.onboardingComplete ?? false,
      createdAt: user.createdAt,
    };
  }

  // ─── Sessions ────────────────────────────────────────────────

  createSession(userId: string, token: string, expiresAt: string): void {
    this.db.prepare('INSERT INTO sessions (id, user_id, token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(
      nanoid(), userId, token, expiresAt, new Date().toISOString(),
    );
  }

  getSessionByToken(token: string): { userId: string } | undefined {
    const r = this.db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?').get(token) as { user_id: string; expires_at: string } | undefined;
    if (!r) return undefined;
    if (new Date(r.expires_at) < new Date()) return undefined;
    return { userId: r.user_id };
  }

  saveAuthNonce(address: string, nonce: string, expiresAt: number): void {
    this.db.prepare(`
      INSERT INTO auth_nonces (address, nonce, expires_at) VALUES (?, ?, ?)
      ON CONFLICT(address) DO UPDATE SET nonce = excluded.nonce, expires_at = excluded.expires_at
    `).run(address.toLowerCase(), nonce, expiresAt);
  }

  getAuthNonce(address: string): { nonce: string; expires: number } | undefined {
    this.purgeExpiredNonces();
    const r = this.db.prepare('SELECT nonce, expires_at FROM auth_nonces WHERE address = ?').get(address.toLowerCase()) as { nonce: string; expires_at: number } | undefined;
    if (!r) return undefined;
    return { nonce: r.nonce, expires: r.expires_at };
  }

  deleteAuthNonce(address: string): void {
    this.db.prepare('DELETE FROM auth_nonces WHERE address = ?').run(address.toLowerCase());
  }

  purgeExpiredNonces(): void {
    this.db.prepare('DELETE FROM auth_nonces WHERE expires_at < ?').run(Date.now());
  }

  isDepositProcessed(txHash: string): boolean {
    const r = this.db.prepare('SELECT 1 FROM processed_deposits WHERE tx_hash = ?').get(txHash.toLowerCase());
    return Boolean(r);
  }

  recordProcessedDeposit(txHash: string, userId: string, amount: number): void {
    this.db.prepare(`
      INSERT INTO processed_deposits (tx_hash, user_id, amount, created_at) VALUES (?, ?, ?, ?)
    `).run(txHash.toLowerCase(), userId, amount, new Date().toISOString());
  }

  // ─── Wallets ─────────────────────────────────────────────────

  getWallet(userId: string): Wallet | undefined {
    const r = this.db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(userId) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    return { userId: r.user_id as string, balancePusd: r.balance_pusd as number, availableBalance: r.available_balance as number, marginUsed: r.margin_used as number, isolatedMargin: r.isolated_margin as number };
  }

  saveWallet(w: Wallet): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO wallets (user_id, balance_pusd, available_balance, margin_used, isolated_margin)
      VALUES (?, ?, ?, ?, ?)
    `).run(w.userId, w.balancePusd, w.availableBalance, w.marginUsed, w.isolatedMargin);
  }

  getWallets(): Wallet[] {
    return (this.db.prepare('SELECT * FROM wallets').all() as Record<string, unknown>[]).map((r) => ({
      userId: r.user_id as string, balancePusd: r.balance_pusd as number, availableBalance: r.available_balance as number,
      marginUsed: r.margin_used as number, isolatedMargin: r.isolated_margin as number,
    }));
  }

  // ─── Markets ─────────────────────────────────────────────────

  getMarkets(): Market[] {
    return (this.db.prepare('SELECT * FROM markets').all() as Record<string, unknown>[]).map(this.rowToMarket);
  }

  saveMarket(m: Market): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO markets (id, symbol, name, asset_class, max_leverage, maintenance_margin_pct, initial_margin_pct,
        tick_size, min_order_size, taker_delay_ms, index_price, mark_price, perp_price, funding_rate, next_funding_time,
        change_24h, volume_24h, open_interest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(m.id, m.symbol, m.name, m.assetClass, m.maxLeverage, m.maintenanceMarginPct, m.initialMarginPct,
      m.tickSize, m.minOrderSize, m.takerDelayMs, m.indexPrice, m.markPrice, m.perpPrice, m.fundingRate,
      m.nextFundingTime, m.change24h, m.volume24h, m.openInterest);
  }

  seedMarketsIfEmpty(): boolean {
    const count = (this.db.prepare('SELECT COUNT(*) as c FROM markets').get() as { c: number }).c;
    if (count > 0) return false;
    const nextFunding = new Date(Date.now() + FUNDING_INTERVAL_HOURS * 3600000).toISOString();
    for (const m of INITIAL_MARKETS) {
      const seed = SEED_PRICES[m.id];
      this.saveMarket({ ...m, indexPrice: seed, markPrice: seed, perpPrice: seed, fundingRate: 0.0001, nextFundingTime: nextFunding, change24h: 0, volume24h: 0, openInterest: 0 });
      for (let i = 200; i >= 0; i--) {
        const price = seed * (1 + (Math.random() - 0.5) * 0.003);
        this.db.prepare('INSERT OR IGNORE INTO candles (market_id, time, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          m.id, Date.now() - i * 3600000, price, price * 1.002, price * 0.998, price, Math.random() * 500,
        );
      }
    }
    return true;
  }

  // ─── Orders, Positions, Trades, Fills, Ledger ────────────────

  saveOrder(o: Order): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO orders (id, user_id, market_id, side, type, price, size, filled_size, leverage, margin_mode,
        time_in_force, post_only, reduce_only, status, signature, sequence, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(o.id, o.userId, o.marketId, o.side, o.type, o.price, o.size, o.filledSize, o.leverage, o.marginMode,
      o.timeInForce, o.postOnly ? 1 : 0, o.reduceOnly ? 1 : 0, o.status, o.signature ?? null, o.sequence, o.createdAt, o.updatedAt);
  }

  getOrders(userId?: string): Order[] {
    const rows = userId
      ? this.db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(userId)
      : this.db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
    return (rows as Record<string, unknown>[]).map(this.rowToOrder);
  }

  savePosition(p: Position): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO positions (id, user_id, market_id, symbol, side, size, entry_price, mark_price, leverage,
        margin_mode, margin, liquidation_price, unrealized_pnl, realized_pnl, funding_paid, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(p.id, p.userId, p.marketId, p.symbol, p.side, p.size, p.entryPrice, p.markPrice, p.leverage,
      p.marginMode, p.margin, p.liquidationPrice, p.unrealizedPnl, p.realizedPnl, p.fundingPaid, p.updatedAt);
  }

  deletePosition(id: string): void {
    this.db.prepare('DELETE FROM positions WHERE id = ?').run(id);
  }

  getPositions(userId?: string): Position[] {
    const rows = userId
      ? this.db.prepare('SELECT * FROM positions WHERE user_id = ?').all(userId)
      : this.db.prepare('SELECT * FROM positions').all();
    return (rows as Record<string, unknown>[]).map(this.rowToPosition);
  }

  saveTrade(t: Trade): void {
    this.db.prepare('INSERT OR REPLACE INTO trades (id, market_id, buy_order_id, sell_order_id, buy_user_id, sell_user_id, price, size, sequence, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      t.id, t.marketId, t.buyOrderId, t.sellOrderId, t.buyUserId, t.sellUserId, t.price, t.size, t.sequence, t.timestamp);
  }

  getTrades(marketId?: string): Trade[] {
    const rows = marketId
      ? this.db.prepare('SELECT * FROM trades WHERE market_id = ? ORDER BY timestamp DESC LIMIT 500').all(marketId)
      : this.db.prepare('SELECT * FROM trades ORDER BY timestamp DESC LIMIT 500').all();
    return (rows as Record<string, unknown>[]).map(this.rowToTrade);
  }

  saveFill(f: Fill): void {
    this.db.prepare('INSERT OR REPLACE INTO fills (id, trade_id, order_id, user_id, market_id, side, price, size, fee, is_maker, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      f.id, f.tradeId, f.orderId, f.userId, f.marketId, f.side, f.price, f.size, f.fee, f.isMaker ? 1 : 0, f.timestamp);
  }

  getFills(userId?: string): Fill[] {
    const rows = userId
      ? this.db.prepare('SELECT * FROM fills WHERE user_id = ? ORDER BY timestamp DESC LIMIT 200').all(userId)
      : this.db.prepare('SELECT * FROM fills ORDER BY timestamp DESC LIMIT 200').all();
    return (rows as Record<string, unknown>[]).map(this.rowToFill);
  }

  saveLedger(e: LedgerEntry): void {
    this.db.prepare('INSERT INTO ledger (id, user_id, type, amount, ref_id, description, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      e.id, e.userId, e.type, e.amount, e.refId ?? null, e.description, e.timestamp);
  }

  getLedger(userId: string): LedgerEntry[] {
    return (this.db.prepare('SELECT * FROM ledger WHERE user_id = ? ORDER BY timestamp DESC LIMIT 200').all(userId) as Record<string, unknown>[]).map((r) => ({
      id: r.id as string, userId: r.user_id as string, type: r.type as LedgerEntry['type'],
      amount: r.amount as number, refId: r.ref_id as string | undefined,
      description: r.description as string, timestamp: r.timestamp as string,
    }));
  }

  // ─── Resting orders ──────────────────────────────────────────

  saveRestingOrders(orders: RestingOrder[]): void {
    this.db.prepare('DELETE FROM resting_orders').run();
    const stmt = this.db.prepare('INSERT INTO resting_orders (id, user_id, market_id, side, price, remaining, timestamp, sequence) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const tx = this.db.transaction((items: RestingOrder[]) => {
      for (const o of items) stmt.run(o.id, o.userId, o.marketId, o.side, o.price, o.remaining, o.timestamp, o.sequence);
    });
    tx(orders);
  }

  getRestingOrders(marketId?: string): RestingOrder[] {
    const rows = marketId
      ? this.db.prepare('SELECT * FROM resting_orders WHERE market_id = ?').all(marketId)
      : this.db.prepare('SELECT * FROM resting_orders').all();
    return (rows as Record<string, unknown>[]).map((r) => ({
      id: r.id as string, userId: r.user_id as string, marketId: r.market_id as string,
      side: r.side as RestingOrder['side'], price: r.price as number, remaining: r.remaining as number,
      timestamp: r.timestamp as number, sequence: r.sequence as number,
    }));
  }

  getCandles(marketId: string): Candle[] {
    return (this.db.prepare('SELECT * FROM candles WHERE market_id = ? ORDER BY time ASC').all(marketId) as Record<string, unknown>[]).map((r) => ({
      time: r.time as number, open: r.open as number, high: r.high as number, low: r.low as number, close: r.close as number, volume: r.volume as number,
    }));
  }

  saveCandle(marketId: string, c: Candle): void {
    this.db.prepare('INSERT OR REPLACE INTO candles (market_id, time, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      marketId, c.time, c.open, c.high, c.low, c.close, c.volume);
  }

  // ─── Algo bots ───────────────────────────────────────────────

  getAlgoBots(userId: string): AlgoBot[] {
    return (this.db.prepare('SELECT * FROM algo_bots WHERE user_id = ?').all(userId) as Record<string, unknown>[]).map((r) => ({
      id: r.id as string, userId: r.user_id as string, name: r.name as string,
      type: r.type as AlgoBot['type'], marketId: r.market_id as string,
      config: JSON.parse(r.config_json as string), status: r.status as AlgoBot['status'],
      pnl: r.pnl as number, createdAt: r.created_at as string, updatedAt: r.updated_at as string,
    }));
  }

  saveAlgoBot(bot: AlgoBot): void {
    this.db.prepare('INSERT OR REPLACE INTO algo_bots (id, user_id, name, type, market_id, config_json, status, pnl, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      bot.id, bot.userId, bot.name, bot.type, bot.marketId, JSON.stringify(bot.config), bot.status, bot.pnl, bot.createdAt, bot.updatedAt);
  }

  deleteAlgoBot(id: string): void {
    this.db.prepare('DELETE FROM algo_bots WHERE id = ?').run(id);
  }

  // ─── Legacy compat: build PersistedStore snapshot ────────────

  toStore(): PersistedStore {
    const candles: Record<string, Candle[]> = {};
    for (const m of this.getMarkets()) candles[m.id] = this.getCandles(m.id);
    return {
      version: 2, sequence: this._sequence,
      users: this.getUsers(), wallets: this.getWallets(),
      orders: this.getOrders(), positions: this.getPositions(),
      trades: this.getTrades(), fills: this.getFills(),
      ledger: [], markets: this.getMarkets(), candles,
      restingOrders: this.getRestingOrders(),
      settlements: [], insuranceFund: this._insuranceFund,
      fundingPayments: [], liquidations: [],
    };
  }

  // ─── Row mappers ─────────────────────────────────────────────

  private rowToUser = (r: Record<string, unknown>): User => ({
    id: r.id as string, email: r.email as string, passwordHash: r.password_hash as string | undefined,
    displayName: r.display_name as string | undefined, bio: r.bio as string | undefined,
    avatarUrl: r.avatar_url as string | undefined, walletAddress: r.wallet_address as string,
    proxyWalletAddress: r.proxy_wallet_address as string, kycTier: r.kyc_tier as User['kycTier'],
    region: r.region as string, onboardingComplete: !!(r.onboarding_complete),
    apiKey: r.api_key as string | undefined, apiSecret: r.api_secret as string | undefined,
    createdAt: r.created_at as string,
  });

  private rowToMarket = (r: Record<string, unknown>): Market => ({
    id: r.id as string, symbol: r.symbol as string, name: r.name as string, assetClass: r.asset_class as Market['assetClass'],
    maxLeverage: r.max_leverage as number, maintenanceMarginPct: r.maintenance_margin_pct as number,
    initialMarginPct: r.initial_margin_pct as number, tickSize: r.tick_size as number,
    minOrderSize: r.min_order_size as number, takerDelayMs: r.taker_delay_ms as number,
    indexPrice: r.index_price as number, markPrice: r.mark_price as number, perpPrice: r.perp_price as number,
    fundingRate: r.funding_rate as number, nextFundingTime: r.next_funding_time as string,
    change24h: r.change_24h as number, volume24h: r.volume_24h as number, openInterest: r.open_interest as number,
  });

  private rowToOrder = (r: Record<string, unknown>): Order => ({
    id: r.id as string, userId: r.user_id as string, marketId: r.market_id as string,
    side: r.side as Order['side'], type: r.type as Order['type'], price: r.price as number,
    size: r.size as number, filledSize: r.filled_size as number, leverage: r.leverage as number,
    marginMode: r.margin_mode as Order['marginMode'], timeInForce: r.time_in_force as Order['timeInForce'],
    postOnly: !!(r.post_only), reduceOnly: !!(r.reduce_only), status: r.status as Order['status'],
    signature: r.signature as string | undefined, sequence: r.sequence as number,
    createdAt: r.created_at as string, updatedAt: r.updated_at as string,
  });

  private rowToPosition = (r: Record<string, unknown>): Position => ({
    id: r.id as string, userId: r.user_id as string, marketId: r.market_id as string, symbol: r.symbol as string,
    side: r.side as Position['side'], size: r.size as number, entryPrice: r.entry_price as number,
    markPrice: r.mark_price as number, leverage: r.leverage as number, marginMode: r.margin_mode as Position['marginMode'],
    margin: r.margin as number, liquidationPrice: r.liquidation_price as number,
    unrealizedPnl: r.unrealized_pnl as number, realizedPnl: r.realized_pnl as number,
    fundingPaid: r.funding_paid as number, updatedAt: r.updated_at as string,
  });

  private rowToTrade = (r: Record<string, unknown>): Trade => ({
    id: r.id as string, marketId: r.market_id as string, buyOrderId: r.buy_order_id as string,
    sellOrderId: r.sell_order_id as string, buyUserId: r.buy_user_id as string, sellUserId: r.sell_user_id as string,
    price: r.price as number, size: r.size as number, sequence: r.sequence as number, timestamp: r.timestamp as string,
  });

  private rowToFill = (r: Record<string, unknown>): Fill => ({
    id: r.id as string, tradeId: r.trade_id as string, orderId: r.order_id as string, userId: r.user_id as string,
    marketId: r.market_id as string, side: r.side as Fill['side'], price: r.price as number, size: r.size as number,
    fee: r.fee as number, isMaker: !!(r.is_maker), timestamp: r.timestamp as string,
  });
}

export type { AlgoBot };
