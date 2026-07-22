import type { Market } from './types';

export const SETTLEMENT_ASSET = 'pUSD';
export const FUNDING_INTERVAL_HOURS = 8;
export const DEFAULT_INTEREST_RATE = 0.0001;
export const TRADING_FEE_RATE = 0.0005;
export const LIQUIDATION_PENALTY_RATE = 0.005;

export const INSURANCE_FUND_CONTRIBUTION_RATE = 0.001;
export const TAKER_DELAY_MS = 250;

export const INITIAL_MARKETS: Omit<Market, 'indexPrice' | 'markPrice' | 'perpPrice' | 'fundingRate' | 'nextFundingTime' | 'change24h' | 'volume24h' | 'openInterest'>[] = [
  { id: 'btc-perp', symbol: 'BTC-PERP', name: 'Bitcoin', assetClass: 'crypto', maxLeverage: 20, maintenanceMarginPct: 0.05, initialMarginPct: 0.05, tickSize: 0.1, minOrderSize: 0.001, takerDelayMs: 250 },
  { id: 'eth-perp', symbol: 'ETH-PERP', name: 'Ethereum', assetClass: 'crypto', maxLeverage: 20, maintenanceMarginPct: 0.05, initialMarginPct: 0.05, tickSize: 0.01, minOrderSize: 0.01, takerDelayMs: 250 },
  { id: 'sol-perp', symbol: 'SOL-PERP', name: 'Solana', assetClass: 'crypto', maxLeverage: 15, maintenanceMarginPct: 0.06, initialMarginPct: 0.067, tickSize: 0.001, minOrderSize: 0.1, takerDelayMs: 250 },
  { id: 'nvda-perp', symbol: 'NVDA-PERP', name: 'NVIDIA', assetClass: 'equity', maxLeverage: 10, maintenanceMarginPct: 0.08, initialMarginPct: 0.1, tickSize: 0.01, minOrderSize: 0.1, takerDelayMs: 0 },
  { id: 'tsla-perp', symbol: 'TSLA-PERP', name: 'Tesla', assetClass: 'equity', maxLeverage: 10, maintenanceMarginPct: 0.08, initialMarginPct: 0.1, tickSize: 0.01, minOrderSize: 0.1, takerDelayMs: 0 },
  { id: 'aapl-perp', symbol: 'AAPL-PERP', name: 'Apple', assetClass: 'equity', maxLeverage: 10, maintenanceMarginPct: 0.08, initialMarginPct: 0.1, tickSize: 0.01, minOrderSize: 0.1, takerDelayMs: 0 },
  { id: 'spx-perp', symbol: 'SPX-PERP', name: 'S&P 500', assetClass: 'index', maxLeverage: 10, maintenanceMarginPct: 0.07, initialMarginPct: 0.1, tickSize: 0.1, minOrderSize: 0.01, takerDelayMs: 0 },
  { id: 'ndx-perp', symbol: 'NDX-PERP', name: 'Nasdaq 100', assetClass: 'index', maxLeverage: 10, maintenanceMarginPct: 0.07, initialMarginPct: 0.1, tickSize: 0.1, minOrderSize: 0.01, takerDelayMs: 0 },
  { id: 'gold-perp', symbol: 'GOLD-PERP', name: 'Gold', assetClass: 'commodity', maxLeverage: 10, maintenanceMarginPct: 0.06, initialMarginPct: 0.1, tickSize: 0.01, minOrderSize: 0.01, takerDelayMs: 0 },
  { id: 'oil-perp', symbol: 'OIL-PERP', name: 'Crude Oil', assetClass: 'commodity', maxLeverage: 10, maintenanceMarginPct: 0.08, initialMarginPct: 0.1, tickSize: 0.01, minOrderSize: 0.01, takerDelayMs: 0 },
];

export const SEED_PRICES: Record<string, number> = {
  'btc-perp': 97500,
  'eth-perp': 3650,
  'sol-perp': 185,
  'nvda-perp': 142.5,
  'tsla-perp': 248.3,
  'aapl-perp': 228.4,
  'spx-perp': 5890,
  'ndx-perp': 21200,
  'gold-perp': 2650,
  'oil-perp': 78.5,
};
