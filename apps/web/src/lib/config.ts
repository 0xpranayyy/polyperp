export const POLYMARKET_API_URL = 'https://api.perpetuals.polymarket.com';
export const POLYMARKET_WS_URL = 'wss://ws.perpetuals.polymarket.com/v1/ws';

/** @deprecated Use Polymarket production API */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? POLYMARKET_API_URL;
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? POLYMARKET_WS_URL;

export const USE_LOCAL_API = process.env.NEXT_PUBLIC_USE_LOCAL_API === 'true';

/** Polymarket mainnet BTC-USD instrument id (stable on production) */
export const DEFAULT_TRADE_MARKET_ID = '6';
export const DEFAULT_TRADE_HREF = `/trade/${DEFAULT_TRADE_MARKET_ID}`;

/** Polygon mainnet pUSD + Perps deposit contract (Polymarket) */
export const PUSD_MAINNET = '0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB' as const;
export const PERPS_DEPOSIT_MAINNET = '0xDCa4af75705dbB50f62437045afF9921947917d2' as const;
