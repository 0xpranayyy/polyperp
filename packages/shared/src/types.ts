export type AssetClass = 'crypto' | 'equity' | 'index' | 'commodity' | 'other';
export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit';
export type TimeInForce = 'GTC' | 'IOC' | 'FOK';
/**
 * `close_only` and `settled` are the terminal statuses added 2026-09-27 for
 * instrument delisting. `unknown` preserves future venue states without
 * claiming they are either resting or terminal.
 */
export type OrderStatus =
  | 'pending'
  | 'open'
  | 'partial'
  | 'filled'
  | 'cancelled'
  | 'rejected'
  | 'close_only'
  | 'settled'
  | 'unknown';
export type MarginMode = 'isolated' | 'cross';
export type PositionSide = 'long' | 'short';
export type KycTier = 0 | 1 | 2;
export type LedgerType = 'deposit' | 'withdraw' | 'fee' | 'funding' | 'pnl' | 'liquidation' | 'insurance';
export type SettlementStatus = 'pending' | 'submitted' | 'confirmed' | 'failed';
export type LiquidationType = 'soft' | 'hard' | 'adl';

/**
 * One rung of an instrument's leverage ladder. `maxLeverage` applies once
 * worst-case position notional reaches `lowerBound`; exceeding it is rejected
 * with `invalid_leverage`.
 * Docs: /perps/learn-about-trading/margin
 */
export interface RiskTier {
  lowerBound: number;
  maxLeverage: number;
}

export interface Market {
  id: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  /** Exact venue category when it differs from the four primary UI groups. */
  venueCategory?: string;
  maxLeverage: number;
  /**
   * Flat per-market maintenance rate, `0.5 / maxLeverage` per docs — not a
   * tunable. Independent of position size, tier, and configured leverage.
   */
  maintenanceMarginPct: number;
  initialMarginPct: number;
  tickSize: number;
  minOrderSize: number;
  indexPrice: number;
  markPrice: number;
  perpPrice: number;
  fundingRate: number;
  nextFundingTime: string;
  change24h: number;
  volume24h: number;
  /** False when the venue ticker omits 24h volume; zero can still be a real value. */
  volume24hAvailable?: boolean;
  /** 24h session open price for live change recalculation */
  openPrice24h?: number;
  openInterest: number;
  takerDelayMs: number;
  /** Polymarket instrument id (mainnet) */
  instrumentId?: number;
  priceDecimals?: number;
  quantityDecimals?: number;
  /** Venue ticker timestamp, when supplied, in Unix milliseconds. */
  tickerTimestamp?: number;
  /** Instrument-specific venue fee override, when active. */
  feeOverride?: { startTime: number; endTime: number | null; tiers: { makerFeeRate: string; takerFeeRate: string }[] };

  // --- Instrument metadata, read straight from GET /v1/info/instruments ---
  /** Funding charge window in hours (`funding_interval`, e.g. 1 for "1h"). */
  fundingIntervalHours?: number;
  /** Minimum order notional in pUSD (`min_notional`). */
  minNotional?: number;
  /** Cap on a single market order's notional (`max_market_notional`). */
  maxMarketNotional?: number;
  /** Cap on a single limit order's notional (`max_limit_notional`). */
  maxLimitNotional?: number;
  /** Leverage ladder; empty when the instrument has a single flat tier. */
  riskTiers?: RiskTier[];
  /** Instrument rejects cross margin when true (`isolated_only`). */
  isolatedOnly?: boolean;
  /** Max concurrent resting orders per account (`max_order_count`). */
  maxOrderCount?: number;
  /** Trade price band half-width used for market-order margining. */
  priceBounds?: number;
  /** Fee charged on liquidation fills (`liquidation_fee`). */
  liquidationFee?: number;
  /** Operator put the instrument in close-only: increases are rejected. */
  closeOnly?: boolean;
  /** Present once the instrument has settled and is being delisted. */
  settled?: boolean;
  /** Optional display override; `symbol` remains the canonical id. */
  displaySymbol?: string;
}

export interface SignedOrderPayload {
  marketId: string;
  side: OrderSide;
  type: OrderType;
  price: string;
  size: string;
  leverage: number;
  marginMode: MarginMode;
  timeInForce: TimeInForce;
  postOnly: boolean;
  reduceOnly: boolean;
  timestamp: number;
  walletAddress: string;
}

export interface Order {
  id: string;
  userId: string;
  marketId: string;
  side: OrderSide;
  type: OrderType;
  price: number;
  size: number;
  filledSize: number;
  leverage: number;
  marginMode: MarginMode;
  timeInForce: TimeInForce;
  postOnly: boolean;
  reduceOnly: boolean;
  status: OrderStatus;
  /** Original status string from Polymarket, retained for audit and future states. */
  venueStatus?: string;
  signature?: string;
  sequence: number;
  /** Polymarket client order id for idempotency / optimistic UI */
  clientOrderId?: string;
  createdAt: string;
  updatedAt: string;
  /** Present on take-profit / stop-loss orders: they act at `triggerPrice`, not `price`. */
  tpsl?: { kind: 'tp' | 'sl'; scope: 'order' | 'position'; triggerPrice: number; armedQuantity?: number };
}

export interface Fill {
  id: string;
  tradeId: string;
  orderId: string;
  userId: string;
  marketId: string;
  side: OrderSide;
  price: number;
  size: number;
  /** Exchange fee only, excluding any builder fee. */
  fee: number;
  /** Builder fee charged on top of `fee`; 0 when unattributed. */
  builderFee?: number;
  /** `fee + builderFee` — the number to show the user as cost. */
  totalFee?: number;
  isMaker: boolean;
  timestamp: string;
  /** Realized PnL before fees. Subtract `totalFee` once for the net. */
  pnl?: number;
  /** Fill came from a liquidation rather than the user's own order. */
  isLiquidation?: boolean;
  /** Fill came from instrument settlement at the 30-min TWAP, fee-free. */
  isSettlement?: boolean;
  /** Position size before this fill, signed. */
  previousSize?: number;
  /** Average entry price of the position before this fill. */
  previousEntryPrice?: number;
  txHash?: string;
}

export interface Trade {
  id: string;
  marketId: string;
  buyOrderId: string;
  sellOrderId: string;
  buyUserId: string;
  sellUserId: string;
  price: number;
  size: number;
  sequence: number;
  timestamp: string;
}

export interface Position {
  id: string;
  userId: string;
  marketId: string;
  symbol: string;
  side: PositionSide;
  size: number;
  entryPrice: number;
  markPrice: number;
  leverage: number;
  marginMode: MarginMode;
  margin: number;
  liquidationPrice: number;
  unrealizedPnl: number;
  realizedPnl: number;
  fundingPaid: number;
  updatedAt: string;
  /** Exchange-reported maintenance margin for this position, in pUSD. */
  maintenanceMargin?: number;
  /** Mark-valued notional (`position_value`). */
  positionValue?: number;
  /** Return on equity as reported by the exchange. */
  returnOnEquity?: number;
}

export interface User {
  id: string;
  email: string;
  passwordHash?: string;
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
  walletAddress: string;
  /** Delegated Polymarket session key, absent until a trading session is approved. */
  proxyWalletAddress?: string;
  kycTier: KycTier;
  region: string;
  onboardingComplete: boolean;
  apiKey?: string;
  apiSecret?: string;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  bio?: string;
  avatarUrl?: string;
  walletAddress: string;
  /** Delegated Polymarket session key, absent until a trading session is approved. */
  proxyWalletAddress?: string;
  kycTier: KycTier;
  region: string;
  onboardingComplete: boolean;
  createdAt: string;
}

export interface UserSettings {
  defaultLeverage: number;
  defaultMarginMode: MarginMode;
  notifications: {
    priceAlerts: boolean;
    liquidationWarnings: boolean;
    fillNotifications: boolean;
    fundingReminders: boolean;
    /** Short sounds for fills, triggered price alerts and urgent account events. */
    sounds: boolean;
  };
  trading: {
    confirmOrders: boolean;
    showPnlInHeader: boolean;
    chartInterval: string;
    /** Worst-price tolerance for market orders, in percent. */
    maxSlippagePct: number;
    /** Dead-man switch: cancel all open orders if PerpsX stops re-arming it. */
    autoCancel: boolean;
  };
  display: {
    compactMode: boolean;
    showFundingOverlay: boolean;
  };
}

export interface Wallet {
  userId: string;
  balancePusd: number;
  /**
   * Collateral free to back NEW orders: equity less reserved initial margin.
   * This is deliberately NOT `withdrawable` — withdrawable additionally
   * subtracts the 10%-of-notional withdrawal floor, which does not apply to
   * opening margin. Docs: /perps/learn-about-trading/margin
   */
  availableBalance: number;
  marginUsed: number;
  isolatedMargin: number;
  /** Amount actually withdrawable, after the 10% notional floor. */
  withdrawable?: number;
  /** Total maintenance margin across open positions. */
  maintenanceMargin?: number;
  /** Mark-valued notional of all open positions, cross and isolated. */
  positionValue?: number;
  /** Exchange is actively liquidating this account. */
  inLiquidation?: boolean;
  /** Account's current volume-based fee tier index. */
  feeTier?: number;
}

export interface LedgerEntry {
  id: string;
  userId: string;
  type: LedgerType;
  amount: number;
  refId?: string;
  timestamp: string;
  description: string;
  /** On-chain / settlement status when applicable */
  status?: SettlementStatus;
}

export interface OrderBookLevel {
  price: number;
  size: number;
  orderCount: number;
}

export interface OrderBook {
  marketId: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  sequence: number;
  timestamp: string;
}

export interface RestingOrder {
  id: string;
  userId: string;
  marketId: string;
  side: OrderSide;
  price: number;
  remaining: number;
  timestamp: number;
  sequence: number;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface PlaceOrderRequest {
  marketId: string;
  side: OrderSide;
  type: OrderType;
  price?: number;
  size: number;
  leverage: number;
  marginMode: MarginMode;
  timeInForce?: TimeInForce;
  postOnly?: boolean;
  reduceOnly?: boolean;
  /** TP trigger price (pUSD per unit) — attached to entry via Polymarket SDK */
  takeProfitPrice?: number;
  /** SL trigger price (pUSD per unit) */
  stopLossPrice?: number;
  /** Market orders only: maximum slippage in percent from the best price. Sent as an IOC limit. */
  maxSlippagePct?: number;
  signature?: string;
  signedOrder?: SignedOrderPayload;
}

export interface SettlementRecord {
  id: string;
  tradeId: string;
  status: SettlementStatus;
  txHash?: string;
  createdAt: string;
  confirmedAt?: string;
}

export interface InsuranceFund {
  balance: number;
  totalContributions: number;
  totalPayouts: number;
}

export interface FundingPayment {
  id: string;
  marketId: string;
  positionId: string;
  userId: string;
  rate: number;
  /** From the account's point of view: negative = paid, positive = received. */
  amount: number;
  timestamp: string;
  /** Signed position size at the payment (positive = long, negative = short). */
  size?: number;
  /** Settlement asset reported by the venue (e.g. USDC). */
  asset?: string;
  direction?: 'paid' | 'received' | 'none';
}

export interface LiquidationRecord {
  id: string;
  userId: string;
  positionId: string;
  marketId: string;
  type: LiquidationType;
  size: number;
  price: number;
  pnl: number;
  penalty: number;
  timestamp: string;
}

export interface EngineEvent {
  id: string;
  type: string;
  payload: unknown;
  sequence: number;
  timestamp: string;
}

export interface WsMessage {
  channel: string;
  market?: string;
  user?: string;
  data?: unknown;
}

export interface ApiCredentials {
  apiKey: string;
  apiSecret: string;
  passphrase: string;
}
