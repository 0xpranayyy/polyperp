export type AssetClass = 'crypto' | 'equity' | 'index' | 'commodity';
export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit';
export type TimeInForce = 'GTC' | 'IOC' | 'FOK';
export type OrderStatus = 'pending' | 'open' | 'partial' | 'filled' | 'cancelled' | 'rejected';
export type MarginMode = 'isolated' | 'cross';
export type PositionSide = 'long' | 'short';
export type KycTier = 0 | 1 | 2;
export type LedgerType = 'deposit' | 'withdraw' | 'fee' | 'funding' | 'pnl' | 'liquidation' | 'insurance';
export type SettlementStatus = 'pending' | 'submitted' | 'confirmed' | 'failed';
export type LiquidationType = 'soft' | 'hard' | 'adl';

export interface Market {
  id: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  maxLeverage: number;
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
  /** 24h session open price for live change recalculation */
  openPrice24h?: number;
  openInterest: number;
  takerDelayMs: number;
  /** Polymarket instrument id (mainnet) */
  instrumentId?: number;
  priceDecimals?: number;
  quantityDecimals?: number;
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
  signature?: string;
  sequence: number;
  /** Polymarket client order id for idempotency / optimistic UI */
  clientOrderId?: string;
  createdAt: string;
  updatedAt: string;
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
  fee: number;
  isMaker: boolean;
  timestamp: string;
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
}

export interface User {
  id: string;
  email: string;
  passwordHash?: string;
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
  walletAddress: string;
  proxyWalletAddress: string;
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
  proxyWalletAddress: string;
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
  };
  trading: {
    confirmOrders: boolean;
    showPnlInHeader: boolean;
    chartInterval: string;
  };
  display: {
    compactMode: boolean;
    showFundingOverlay: boolean;
  };
}

export interface Wallet {
  userId: string;
  balancePusd: number;
  availableBalance: number;
  marginUsed: number;
  isolatedMargin: number;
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
  amount: number;
  timestamp: string;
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
