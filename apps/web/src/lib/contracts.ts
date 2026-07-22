import { PUSD_MAINNET, PERPS_DEPOSIT_MAINNET, POLYMARKET_API_URL } from '@/lib/config';

export const VAULT_ABI = [] as const;
export const ERC20_ABI = [] as const;

/** Polymarket mainnet — deposits via @polymarket/client SDK */
export const VAULT_ADDRESS = PERPS_DEPOSIT_MAINNET;
export const PUSD_ADDRESS = PUSD_MAINNET;
export const ON_CHAIN_ENABLED = true;

export const POLYMARKET_DOCS = 'https://docs.polymarket.com/perps/trading';
export const POLYMARKET_API = POLYMARKET_API_URL;
