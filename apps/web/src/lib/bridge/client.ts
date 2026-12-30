/**
 * Polymarket Bridge API client (spec: docs.polymarket.com/api-spec/bridge-openapi.yaml).
 * The API allows browser calls (CORS `*`), and nothing here is secret: the
 * builder code is a public attribution id.
 */
import {
  BridgeDataError,
  parseBridgeAddresses,
  parseSupportedAssets,
  type BridgeAddresses,
  type BridgeAsset,
} from './assets';

export const BRIDGE_BASE = 'https://bridge.polymarket.com';
const TIMEOUT_MS = 20_000;

export type BridgeErrorKind = 'network' | 'bad_request' | 'server' | 'invalid_response';

export class BridgeApiError extends Error {
  constructor(message: string, readonly kind: BridgeErrorKind, readonly status?: number) {
    super(message);
    this.name = 'BridgeApiError';
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

async function call<T>(path: string, init: RequestInit & { builderCode?: string | null } = {}, fetcher: FetchLike = fetch): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (init.body) headers['content-type'] = 'application/json';
  if (init.builderCode && /^0x[0-9a-fA-F]{64}$/.test(init.builderCode)) headers['X-Builder-Code'] = init.builderCode;
  let res: Response;
  try {
    res = await fetcher(`${BRIDGE_BASE}${path}`, { method: init.method ?? 'GET', body: init.body, headers, signal: ctrl.signal, cache: 'no-store' });
  } catch {
    throw new BridgeApiError('Could not reach the Polymarket bridge. Check your connection and try again.', 'network');
  } finally {
    clearTimeout(timer);
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* handled below */ }
  if (!res.ok) {
    const msg = (body as { error?: unknown })?.error;
    const detail = typeof msg === 'string' && msg ? msg : `HTTP ${res.status}`;
    throw new BridgeApiError(`Bridge: ${detail}`, res.status >= 500 ? 'server' : 'bad_request', res.status);
  }
  if (body == null) throw new BridgeApiError('Bridge returned an empty response', 'invalid_response', res.status);
  return body as T;
}

function wrapData<T>(fn: () => T): T {
  try { return fn(); } catch (e) {
    if (e instanceof BridgeDataError) throw new BridgeApiError(e.message, 'invalid_response');
    throw e;
  }
}

// ---------- Endpoints ----------

let assetsCache: { at: number; data: BridgeAsset[] } | null = null;
const ASSETS_TTL_MS = 5 * 60_000;

/** GET /supported-assets, cached briefly. Pass `fresh` to revalidate before submitting. */
let assetsRequest: Promise<BridgeAsset[]> | undefined;
export async function getSupportedAssets(opts: { fresh?: boolean; fetcher?: FetchLike } = {}) {
  if (opts.fetcher || opts.fresh) return loadSupportedAssets(opts);
  return assetsRequest ??= loadSupportedAssets(opts).finally(() => { assetsRequest = undefined; });
}

async function loadSupportedAssets(opts: { fresh?: boolean; fetcher?: FetchLike } = {}): Promise<BridgeAsset[]> {
  if (!opts.fresh && assetsCache && Date.now() - assetsCache.at < ASSETS_TTL_MS) return assetsCache.data;
  const json = await call<unknown>('/supported-assets', {}, opts.fetcher);
  const data = wrapData(() => parseSupportedAssets(json));
  if (data.length === 0) throw new BridgeApiError('The bridge listed no supported assets', 'invalid_response');
  assetsCache = { at: Date.now(), data };
  return data;
}

/** POST /deposit for the resolved Polymarket wallet (never the connected EOA unless it is the account). */
export async function createDepositAddresses(polymarketWallet: string, opts: { builderCode?: string | null; fetcher?: FetchLike } = {}): Promise<BridgeAddresses> {
  const json = await call<unknown>('/deposit', { method: 'POST', body: JSON.stringify({ address: polymarketWallet }), builderCode: opts.builderCode }, opts.fetcher);
  return wrapData(() => parseBridgeAddresses(json));
}

export interface WithdrawAddressRequest {
  polymarketWallet: string;
  toChainId: string;
  toTokenAddress: string;
  recipient: string;
}

/** POST /withdraw. Only call when ready to execute (docs: do not pre-generate). */
export async function createWithdrawalAddresses(req: WithdrawAddressRequest, opts: { builderCode?: string | null; fetcher?: FetchLike } = {}): Promise<BridgeAddresses> {
  const json = await call<unknown>('/withdraw', {
    method: 'POST',
    body: JSON.stringify({ address: req.polymarketWallet, toChainId: req.toChainId, toTokenAddress: req.toTokenAddress, recipientAddr: req.recipient }),
    builderCode: opts.builderCode,
  }, opts.fetcher);
  return wrapData(() => parseBridgeAddresses(json));
}

export interface QuoteRequest {
  fromAmountBaseUnit: string;
  fromChainId: string;
  fromTokenAddress: string;
  recipientAddress: string;
  toChainId: string;
  toTokenAddress: string;
}

export interface BridgeQuote {
  quoteId: string;
  estCheckoutTimeMs: number | null;
  estInputUsd: number | null;
  estOutputUsd: number | null;
  estToTokenBaseUnit: string | null;
  fees: {
    gasUsd: number | null;
    appFeeLabel: string | null;
    appFeeUsd: number | null;
    fillCostUsd: number | null;
    swapImpactUsd: number | null;
    totalImpactUsd: number | null;
    maxSlippage: number | null;
    minReceived: number | null;
  };
  /** When this quote was fetched, to detect staleness. */
  at: number;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseQuote(json: unknown, at = Date.now()): BridgeQuote {
  const q = json as Record<string, unknown>;
  const f = (q?.estFeeBreakdown ?? {}) as Record<string, unknown>;
  const out = typeof q?.estToTokenBaseUnit === 'string' && /^\d+$/.test(q.estToTokenBaseUnit) ? q.estToTokenBaseUnit : null;
  if (!q || (out == null && num(q.estOutputUsd) == null)) throw new BridgeDataError('Quote is missing an estimated output');
  return {
    quoteId: typeof q.quoteId === 'string' ? q.quoteId : '',
    estCheckoutTimeMs: num(q.estCheckoutTimeMs),
    estInputUsd: num(q.estInputUsd),
    estOutputUsd: num(q.estOutputUsd),
    estToTokenBaseUnit: out,
    fees: {
      gasUsd: num(f.gasUsd),
      appFeeLabel: typeof f.appFeeLabel === 'string' ? f.appFeeLabel : null,
      appFeeUsd: num(f.appFeeUsd),
      fillCostUsd: num(f.fillCostUsd),
      swapImpactUsd: num(f.swapImpactUsd),
      totalImpactUsd: num(f.totalImpactUsd),
      maxSlippage: num(f.maxSlippage),
      minReceived: num(f.minReceived),
    },
    at,
  };
}

/** POST /quote. Read-only: creates nothing. */
export async function getQuote(req: QuoteRequest, opts: { fetcher?: FetchLike } = {}): Promise<BridgeQuote> {
  if (!/^\d+$/.test(req.fromAmountBaseUnit) || req.fromAmountBaseUnit === '0') throw new BridgeApiError('Enter an amount to quote', 'bad_request');
  const json = await call<unknown>('/quote', { method: 'POST', body: JSON.stringify(req) }, opts.fetcher);
  return wrapData(() => parseQuote(json));
}

export const BRIDGE_STATUSES = ['DEPOSIT_DETECTED', 'PROCESSING', 'ORIGIN_TX_CONFIRMED', 'SUBMITTED', 'COMPLETED', 'FAILED'] as const;
export type BridgeStatus = (typeof BRIDGE_STATUSES)[number] | 'UNKNOWN';

export interface BridgeTransaction {
  fromChainId: string;
  fromTokenAddress: string;
  fromAmountBaseUnit: string;
  toChainId: string;
  toTokenAddress: string;
  status: BridgeStatus;
  txHash: string | null;
  createdTimeMs: number | null;
}

export function parseStatus(json: unknown): { transactions: BridgeTransaction[]; nextCursor: string | null } {
  const j = json as { transactions?: unknown; nextCursor?: unknown };
  if (!Array.isArray(j?.transactions)) throw new BridgeDataError('Status response is missing `transactions`');
  const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
  return {
    transactions: (j.transactions as Record<string, unknown>[]).map((t) => {
      const status = str(t.status).toUpperCase();
      return {
        fromChainId: str(t.fromChainId),
        fromTokenAddress: str(t.fromTokenAddress),
        fromAmountBaseUnit: str(t.fromAmountBaseUnit),
        toChainId: str(t.toChainId),
        toTokenAddress: str(t.toTokenAddress),
        // Unknown statuses are kept visible rather than mapped onto a known one.
        status: (BRIDGE_STATUSES as readonly string[]).includes(status) ? (status as BridgeStatus) : 'UNKNOWN',
        txHash: typeof t.txHash === 'string' && t.txHash ? t.txHash : null,
        createdTimeMs: typeof t.createdTimeMs === 'number' ? t.createdTimeMs : null,
      };
    }),
    nextCursor: typeof j.nextCursor === 'string' && j.nextCursor ? j.nextCursor : null,
  };
}

/** GET /status/{bridgeAddress}: the newest page is enough to follow a transfer just started. */
export async function getBridgeStatus(bridgeAddress: string, opts: { limit?: number; cursor?: string | null; fetcher?: FetchLike } = {}) {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
  const query = new URLSearchParams({ limit: String(limit) });
  if (opts.cursor) query.set('cursor', opts.cursor);
  const json = await call<unknown>(`/status/${encodeURIComponent(bridgeAddress)}?${query.toString()}`, {}, opts.fetcher);
  return wrapData(() => parseStatus(json));
}

export const isTerminal = (s: BridgeStatus) => s === 'COMPLETED' || s === 'FAILED';

/** Funds held, failed or stuck: the bridge provider's support (docs: trading/bridge/status). */
export const BRIDGE_SUPPORT_URL = 'https://intercom.help/funxyz/en/articles/10732578-contact-us';
export const DEPOSIT_RECOVERY_URL = 'https://recovery.polymarket.com/';
