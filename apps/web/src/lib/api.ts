import { calcInitialMargin, type UserProfile, type UserSettings, type AlgoBot, type SignupRequest, type LoginRequest, type FundingPayment } from '@polyperp/shared';
import { displayNameFor, setAccountLabel } from '@/lib/accounts';
import type { Market, Order, LedgerEntry, PlaceOrderRequest, OrderBook, Trade, Candle, Fill } from '@polyperp/shared';
import { OrderSide, PerpsKlineInterval, PerpsTimeInForce, type PlacePerpsOrderRequest, type PlacePerpsOrderWithTpSlRequest } from '@polymarket/client';
import { PerpsPnlInterval } from '@polymarket/bindings/perps';
import { isTradingPaused, isWalletRestricted } from '@/lib/ops-status';
import { getPublicClient, requireSession, getActiveSession, requireSecureClient, getFundingClientForActiveAccount, ensureBuilderAttributedSession } from '@/lib/polymarket/session';
import { setFundingWithdrawalGrant } from '@/lib/polymarket/funding-client';
import { checkSigningSession, protectiveSession, recordTriggers } from './polymarket/signing-session';
import { builderFeeOrderGate, refreshBuilderApproval, refreshBuilderFeeSettings, useBuilderFee } from '@/lib/polymarket/builder-fee';
import { buildPlaceOrderRequest, formatPerpsDecimal, formatLimitOrderPrice, newClientOrderId, orderStatusMessage, validateOrderPreTrade, aggressiveLimitPrice, exposureFor } from '@/lib/polymarket/orders';
import {
  instrumentToMarket,
  perpsBookToOrderBook,
  perpsCandleToCandle,
  perpsFillToFill,
  perpsOrderToOrder,
  perpsTradeToTrade,
  perpsDepositToLedgerEntry,
  perpsWithdrawalToLedgerEntry,
  perpsFundingPaymentToFundingPayment,
  portfolioToPositions,
  portfolioToWallet,
} from '@/lib/polymarket/adapters';
import { USE_LOCAL_API, API_URL } from '@/lib/config';
import { resolveMarketFromRoute } from '@/lib/polymarket/adapters';
import { loadSettings, saveSettings } from '@/lib/settings-store';
import { IndeterminateResultError, runSignedOnce, withRetry } from '@/lib/retry';
import { PUSD_ADDRESS } from '@/lib/bridge/assets';
import { PERPS_DEPOSIT_ADDRESS } from '@/lib/polymarket/funding';
import { publicClientFor } from '@/lib/bridge/evm';
import { erc20Abi } from 'viem';
import { polygon } from 'viem/chains';
import { closeQuantity } from '@/lib/trading-tools';
import { assertPerpsCancelAccepted } from '@/lib/polymarket/cancel-result';
import { parsePnlPoints, type PnlPoint } from '@/lib/pnl';
import { logAudit } from '@/lib/audit-log';
import { reportOrderEvidence, placedRef, reasonOf, trackActivity } from '@/lib/activity-client';
import { orderFingerprint, releaseClientOrderId, reserveClientOrderId } from '@/lib/client-order-id';
import { estimateOrderCosts, isStaleTicker } from '@/lib/polymarket/order-costs';
import { acknowledgedBuilderMatches, orderRejectionDiagnostic } from '@/lib/polymarket/order-diagnostics';
import { useStore } from '@/lib/store';
import { normalizeTradingError, TradingError } from '@/lib/trading-errors';
import { isRateLimited, isRateLimitError, noteRateLimited, retryAfterSeconds } from '@/lib/rate-limit';
import { assertBetaClientAction } from '@/lib/beta-client';
import { isGeoOrderAllowed } from '@/lib/geo';
import {
  FundingOutcomeError,
  assertFundingRecoveryStorage,
  assertFundingWallet,

  getDirectFundingAttempt,
  normalizeFundingError,
  pusdToBaseUnits,
  saveDirectFundingAttempt,
  validateDepositAmount,
  validateWithdrawAmount,
  ensureExactAllowance,
} from '@/lib/polymarket/funding';

import { journal } from './polymarket/funding-journal';
import { isUserRejection } from './bridge/flows';

let marketsCache: Market[] = [];
let marketsCacheAt = 0;
let marketsInflight: Promise<Market[]> | null = null;
const MARKETS_CACHE_MS = 10_000;

async function assertGeoOrderAllowed(reduceOnly: boolean): Promise<void> {
  let localAccess: string = 'unknown';
  try {
    // Polymarket evaluates the same client request's network location. The
    // Vercel edge header can disagree (for example with mobile carrier egress),
    // so it must not veto a valid live Polymarket decision.
    const polymarketResponse = await fetch('https://polymarket.com/api/geoblock', {
      cache: 'no-store', mode: 'cors', signal: AbortSignal.timeout(5_000),
    });
    if (!polymarketResponse.ok) throw new Error('polymarket_geo_check_failed');
    const polymarket = await polymarketResponse.json() as { blocked?: boolean; country?: string; region?: string };
    if (typeof polymarket.blocked !== 'boolean' || !/^[A-Z]{2}$/i.test(polymarket.country ?? '')) throw new Error('invalid_geoblock_response');
    const localResponse = await fetch('/api/geo/status', { cache: 'no-store', credentials: 'same-origin' });
    if (!localResponse.ok) throw new Error('operator_geo_check_failed');
    const local = await localResponse.json() as { operatorAccess?: string };
    localAccess = local.operatorAccess ?? 'unknown';
    if (localAccess === 'unknown') throw new Error('operator_geo_check_unknown');
    if (localAccess === 'blocked' || (localAccess === 'close_only' && !reduceOnly)) {
      throw new TradingError('Perps location eligibility could not be verified.', 'GEO_RESTRICTED');
    }
    if (!isGeoOrderAllowed({ access: localAccess as 'allowed' | 'close_only' | 'blocked' | 'unknown',
      polymarketBlocked: polymarket.blocked, country: polymarket.country, region: polymarket.region, reduceOnly })) {
      throw new TradingError('Perps location eligibility could not be verified.', 'GEO_RESTRICTED');
    }
  } catch (error) {
    if (error instanceof TradingError && error.code === 'GEO_RESTRICTED') throw error;
    // Provider outage: use the app's edge result only for the existing
    // reduce-only fallback. Never allow new exposure without live verification.
    try {
      const localResponse = await fetch('/api/geo/status', { cache: 'no-store', credentials: 'same-origin' });
      if (localResponse.ok) {
        const local = await localResponse.json() as { access?: string };
        localAccess = local.access ?? 'unknown';
      }
    } catch { /* stay unknown and fail closed below */ }
    if (localAccess === 'close_only' && reduceOnly) return;
    throw new TradingError('Perps location eligibility could not be verified.', 'GEO_RESTRICTED');
  }
}

async function loadMarkets(force = false): Promise<Market[]> {
  const now = Date.now();
  if (!force && marketsCache.length > 0 && now - marketsCacheAt < MARKETS_CACHE_MS) {
    return marketsCache;
  }
  if (marketsInflight) return marketsInflight;

  marketsInflight = (async () => {
    try {
      const client = getPublicClient();
      const [instruments, tickers] = await Promise.all([
        client.fetchPerpsInstruments(),
        client.fetchPerpsTickers(),
      ]);
      const tickerById = new Map(tickers.map((t) => [t.instrumentId, t]));
      marketsCache = instruments.map((inst) =>
        instrumentToMarket(inst, tickerById.get(inst.id)),
      );
      marketsCacheAt = Date.now();
      return marketsCache;
    } catch (err) {
      console.error('[loadMarkets]', err);
      throw err;
    }
  })();

  try {
    return await marketsInflight;
  } finally {
    marketsInflight = null;
  }
}

let feeScheduleCache: { at: number; data: Awaited<ReturnType<ReturnType<typeof getPublicClient>['fetchPerpsFees']>> } | null = null;
async function loadFeeSchedule() {
  if (feeScheduleCache && Date.now() - feeScheduleCache.at < 60_000) return feeScheduleCache.data;
  const data = await getPublicClient().fetchPerpsFees();
  feeScheduleCache = { at: Date.now(), data };
  return data;
}

async function optionalFeeSchedule() {
  try { return await loadFeeSchedule(); } catch { return []; }
}

function localHeaders(token?: string) {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function localReq<T>(path: string, opts: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { ...opts, headers: { ...localHeaders(token), ...(opts.headers as Record<string, string>) } });
  if (!res.ok) {
    let err = res.statusText;
    try { const j = await res.json(); err = j.error ?? err; } catch { /* */ }
    throw new Error(typeof err === 'string' ? err : JSON.stringify(err));
  }
  return res.json();
}

function marketById(id: string): Market {
  const resolved = resolveMarketFromRoute(marketsCache, id);
  if (resolved) return resolved;
  throw new Error(`Market ${id} not found`);
}

function assertOrderSubmissionAllowed(opts: { reduceOnly?: boolean } = {}): void {
  assertBetaClientAction(opts.reduceOnly ? 'recovery' : 'new-risk');
  // Operator pause (see lib/server/ops.ts): closing and reducing stay possible.
  if (!opts.reduceOnly && isTradingPaused()) {
    throw new TradingError('New orders are paused', 'PAUSED');
  }
  if (!opts.reduceOnly && isWalletRestricted()) {
    throw new TradingError('Wallet restricted', 'RESTRICTED');
  }
  const builderFeeState = useBuilderFee.getState();
  if (builderFeeState.selfBuilderAccount) {
    throw new TradingError('The PerpsX builder account cannot trade through its own attribution', 'BUILDER_SELF_ACCOUNT');
  }
  const builderFeeGate = builderFeeOrderGate(useBuilderFee.getState(), !!opts.reduceOnly);
  if (builderFeeGate !== 'allow') {
    if (builderFeeGate === 'attribution-unavailable') {
      throw new TradingError('PerpsX builder attribution is unavailable; new orders are paused', 'ATTRIBUTION_UNAVAILABLE');
    }
    if (builderFeeGate === 'approval-required') {
      throw new TradingError('Builder fee approval required', 'FEE_APPROVAL');
    }
    throw new TradingError('Builder approval status could not be verified', 'BUILDER_APPROVAL_STATUS');
  }
  if (isRateLimited()) {
    throw new TradingError('The exchange is rate limiting requests', 'RATE_LIMIT');
  }
}

async function prepareOrderSession() {
  try {
    await refreshBuilderFeeSettings();
    // Polymarket only resolves a positive builder tag when the trader has a
    // positive saved fee approval. For any order type, keep an unapproved
    // session available long enough for the gate to show explicit consent;
    // the gate still blocks submission until both approval and tag are verified.
    const attributed = await ensureBuilderAttributedSession(true);
    await refreshBuilderApproval(attributed);
    return attributed;
  } catch (err) {
    // Keep SDK/network internals out of the order ticket while preserving the
    // safe, actionable error category for the user.
    throw normalizeTradingError(err);
  }
}

/**
 * Confirm account leverage/margin mode before submitting an order. This is a
 * separate command from order placement: a malformed leverage acknowledgement
 * must never be presented as an order that may have reached the venue.
 */
async function ensureMarketLeverage(
  session: ReturnType<typeof requireSession>,
  request: { instrumentId: number; leverage: number; crossMargin: boolean },
): Promise<void> {
  const matchesRequestedConfig = async () => {
    const configs = await session.fetchAccountConfig({ instrumentId: request.instrumentId });
    return configs.some((config) =>
      config.instrumentId === request.instrumentId
      && config.leverage === request.leverage
      && config.cross === request.crossMargin,
    );
  };

  try {
    if (await matchesRequestedConfig()) return;

    try {
      const updated = await session.updateLeverage(request);
      if (updated.instrumentId === request.instrumentId
        && updated.leverage === request.leverage
        && updated.crossMargin === request.crossMargin) return;
      // An acknowledgement for different settings is not confirmation.
      // Read back the account configuration before allowing the order.
      throw new Error('Leverage acknowledgement does not match requested settings');
    } catch (err) {
      if (isRateLimitError(err)) {
        noteRateLimited(retryAfterSeconds(err));
        throw new TradingError('The exchange is rate limiting requests', 'RATE_LIMIT');
      }
      // The setting write may have completed even if its acknowledgement could
      // not be parsed. Read the setting back; never assume it succeeded.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (await matchesRequestedConfig()) return;
        } catch (readErr) {
          if (isRateLimitError(readErr)) {
            noteRateLimited(retryAfterSeconds(readErr));
            throw new TradingError('The exchange is rate limiting requests', 'RATE_LIMIT');
          }
          throw readErr;
        }
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (2 ** attempt)));
      }
      throw new TradingError('Leverage update was not confirmed', 'LEVERAGE_UNCONFIRMED');
    }
  } catch (err) {
    if (err instanceof TradingError) throw err;
    if (isRateLimitError(err)) {
      noteRateLimited(retryAfterSeconds(err));
      throw new TradingError('The exchange is rate limiting requests', 'RATE_LIMIT');
    }
    throw new TradingError('Leverage settings could not be verified', 'LEVERAGE_UNCONFIRMED');
  }
}

export { orderStatusMessage };

/** This deposit's ledger record, matched by transaction hash (server-side filter). */
async function findDeposit(session: ReturnType<typeof requireSession>, hash: string) {
  const want = hash.toLowerCase();
  for await (const page of session.listDeposits({ hash })) {
    const hit = page.items.find((d) => String(d.hash).toLowerCase() === want);
    if (hit) return hit;
    break;
  }
  return null;
}

/** This withdrawal's ledger record, matched by the id `withdrawFromPerps` returned. */
async function findWithdrawal(session: ReturnType<typeof requireSession>, id: string, since: number) {
  for await (const page of session.listWithdrawals({ start: since - 120_000 })) {
    const hit = page.items.find((w) => String(w.withdrawalId) === id);
    if (hit) return hit;
  }
  return null;
}

async function findRecentDeposit(session: ReturnType<typeof requireSession>, amountBase: bigint, since: number): Promise<string | null> {
  for await (const page of session.listDeposits({ start: since })) {
    const hits = page.items.filter((d) => String(d.amount) === amountBase.toString() && Number(d.createdTimestamp) >= since);
    if (hits.length === 1) return String(hits[0].hash);
    break;
  }
  return null;
}

async function findRecentWithdrawal(session: ReturnType<typeof requireSession>, amountBase: bigint, since: number): Promise<string | null> {
  for await (const page of session.listWithdrawals({ start: since })) {
    const hits = page.items.filter((w) => String(w.amount) === amountBase.toString() && Number(w.createdTimestamp) >= since);
    if (hits.length === 1) return String(hits[0].withdrawalId);
    break;
  }
  return null;
}

/** Newest fills loaded for the fills views and portfolio stats. */
const FILLS_PAGE_CAP = 100;
/** 50 pages × 100 payments: about 50 days of hourly funding on ~3 positions. */
const FUNDING_PAGE_CAP = 50;

export const api = {
  getNonce: async (_address: string) => ({ nonce: 'polymarket', message: 'Polymarket session' }),

  walletAuth: async (data: { address: string }) => ({
    user: {
      id: data.address,
      email: `${data.address.toLowerCase()}@wallet.polyperp`,
      displayName: displayNameFor(data.address),
      walletAddress: data.address,
      proxyWalletAddress: data.address,
      kycTier: 0 as const,
      region: 'unspecified',
      onboardingComplete: true,
      createdAt: new Date().toISOString(),
    } satisfies UserProfile,
    token: data.address,
    isNew: false,
  }),

  signup: async (_data: SignupRequest) => {
    throw new Error('Email signup is not available on Polymarket mainnet. Connect your wallet.');
  },

  login: async (_data: LoginRequest) => {
    throw new Error('Email login is not available on Polymarket mainnet. Connect your wallet.');
  },

  getMe: async (token: string) => api.walletAuth({ address: token }).then((r) => r.user),

  // There is no server-side profile on Polymarket mode: the display name is a
  // local account label (disclosed in the privacy policy). This previously
  // returned the edit without storing it, so every save silently reverted.
  updateProfile: async (token: string, data: { displayName?: string; bio?: string; region?: string }) => {
    if (data.displayName !== undefined) {
      const name = data.displayName.trim().slice(0, 32);
      setAccountLabel(token, name || `${token.slice(0, 6)}…${token.slice(-4)}`);
    }
    return api.getMe(token);
  },

  completeOnboarding: async (token: string, _kycTier?: number) => api.getMe(token),

  getSettings: async (token: string): Promise<UserSettings> => loadSettings(token),

  updateSettings: async (token: string, settings: Partial<UserSettings>): Promise<UserSettings> => {
    const current = loadSettings(token);
    const next = {
      ...current,
      ...settings,
      notifications: { ...current.notifications, ...settings.notifications },
      trading: { ...current.trading, ...settings.trading },
      display: { ...current.display, ...settings.display },
    };
    return saveSettings(next, token);
  },

  getPortfolioStats: async (token: string) => {
    const session = requireSession();
    const portfolio = await session.fetchPortfolio();
    // Venue-reported 7-day stats. Null when the endpoint fails, so the UI shows
    // "—" instead of a made-up zero.
    let volume7d: number | null = null;
    let makerShare7d: number | null = null;
    try {
      const stats = await session.fetchStats();
      const vol = parseFloat(String(stats.volume7d));
      const makerVol = parseFloat(String(stats.makerVolume7d));
      if (Number.isFinite(vol)) volume7d = vol;
      if (Number.isFinite(vol) && Number.isFinite(makerVol) && vol > 0) makerShare7d = makerVol / vol;
    } catch {
      /* optional */
    }

    // Fill history is paged; getFills loads at most FILLS_PAGE_CAP of the newest
    // fills, so counts and fees describe those fills, not the account lifetime.
    const fills = await api.getFills(token);
    // `fee` is Polymarket's venue fee; the user's full execution cost also
    // includes the builder fee when present.
    const totalFees = fills.reduce((s, f) => s + (f.totalFee ?? f.fee ?? 0), 0);

    return {
      balance: parseFloat(String(portfolio.margin.totalAccountValue)),
      available: parseFloat(String(portfolio.withdrawable)),
      marginUsed: parseFloat(String(portfolio.margin.totalInitialMargin)),
      unrealizedPnl: portfolio.positions.reduce((s, p) => s + parseFloat(String(p.unrealizedPnl)), 0),
      totalFees,
      openPositions: portfolio.positions.length,
      totalTrades: fills.length,
      fillsCapped: fills.length >= FILLS_PAGE_CAP,
      volume7d,
      makerShare7d,
    };
  },

  /** Live Polymarket Perps fee schedule. Rates and thresholds are venue-owned. */
  getPerpsFeeSchedule: loadFeeSchedule,

  getEquityHistory: async (_token: string, interval: PerpsPnlInterval, days: number): Promise<{ timestamp: number; equity: number }[]> => {
    const session = requireSession();
    const start = Date.now() - days * 24 * 60 * 60 * 1000;
    const points: { timestamp: number; equity: number }[] = [];
    for await (const page of session.listEquityHistory({ interval, start })) {
      for (const p of page.items) {
        points.push({ timestamp: p.timestamp, equity: parseFloat(String(p.equity)) });
      }
    }
    return points.sort((a, b) => a.timestamp - b.timestamp);
  },

  /**
   * Realized PnL per bucket (docs: GET /v1/account/pnl — each point is PnL
   * realized inside its bucket, not a running total; empty buckets omitted).
   */
  getRealizedPnl: async (_token: string, interval: '1h' | '4h' | '1d' | '1w', days: number): Promise<PnlPoint[]> => {
    const session = requireSession();
    const start = Date.now() - days * 24 * 60 * 60 * 1000;
    const raw: { timestamp: number; pnl: string }[] = [];
    let pages = 0;
    for await (const page of session.listPnlHistory({ interval: interval as PerpsPnlInterval, start })) {
      for (const p of page.items) raw.push({ timestamp: Number(p.timestamp), pnl: String(p.pnl) });
      if (++pages >= 10) break; // 10 × 1000 buckets is far beyond any range offered
    }
    return parsePnlPoints(raw);
  },

  /** Newest account notifications (one page) and the unread count. */
  getNotifications: async (_token: string, limit = 50) => {
    const session = requireSession();
    const [page, unread] = await Promise.all([
      session.listNotifications({ limit }).firstPage(),
      session.fetchUnreadNotificationsCount().catch(() => null),
    ]);
    return { items: page.items as unknown as Record<string, unknown>[], unread: unread == null ? null : Number(unread) };
  },

  /** Mark everything up to (and including) this notification read. */
  markNotificationsRead: async (_token: string, upTo: { id: string; timestamp: number }) => {
    await requireSession().markNotificationsRead({ upTo });
  },

  getMarkets: async (assetClass?: string) => {
    if (USE_LOCAL_API) return localReq<Market[]>(assetClass ? `/markets?assetClass=${assetClass}` : '/markets');
    const markets = await loadMarkets();
    return assetClass ? markets.filter((m) => m.assetClass === assetClass) : markets;
  },

  getHealth: async () => {
    if (USE_LOCAL_API) return localReq<{ status: string; markets: number; insuranceFund: number; restingOrders: number }>('/health');
    const markets = marketsCache.length > 0 ? marketsCache : await loadMarkets();
    return { status: 'ok', markets: markets.length, insuranceFund: 0, restingOrders: 0 };
  },

  getMarket: async (id: string) => {
    if (USE_LOCAL_API) return localReq<Market>(`/markets/${id}`);
    if (marketsCache.length === 0) await loadMarkets();
    return marketById(id);
  },

  getOrderBook: async (id: string) => {
    if (USE_LOCAL_API) return localReq<OrderBook>(`/markets/${id}/orderbook`);
    if (marketsCache.length === 0) await loadMarkets();
    const market = marketById(id);
    const book = await getPublicClient().fetchPerpsBook({
      instrumentId: market.instrumentId!,
      depth: 100 as const,
    });
    return perpsBookToOrderBook(id, book);
  },

  getTrades: async (id: string) => {
    if (USE_LOCAL_API) return localReq<Trade[]>(`/markets/${id}/trades`);
    if (marketsCache.length === 0) await loadMarkets();
    const market = marketById(id);
    const pages = getPublicClient().listPerpsTrades({ instrumentId: market.instrumentId! });
    const trades: Trade[] = [];
    for await (const page of pages) {
      trades.push(...page.items.map((t) => perpsTradeToTrade(t, id)));
      if (trades.length >= 50) break;
    }
    return trades.slice(0, 50);
  },

  getCandles: async (id: string, interval: '1m' | '5m' | '15m' | '1h' | '4h' | '1d' = '1h') => {
    if (USE_LOCAL_API) return localReq<Candle[]>(`/markets/${id}/candles`);
    if (marketsCache.length === 0) await loadMarkets();
    const market = marketById(id);
    const intervalMap = {
      '1m': PerpsKlineInterval.OneMinute,
      '5m': PerpsKlineInterval.FiveMinutes,
      '15m': PerpsKlineInterval.FifteenMinutes,
      '1h': PerpsKlineInterval.OneHour,
      '4h': PerpsKlineInterval.FourHours,
      '1d': PerpsKlineInterval.OneDay,
    } as const;
    // Enough history for the indicators (MACD needs 34 bars). The SDK defaults
    // to the last 24h without `start`; one request still returns all of these.
    const limit = interval === '1m' ? 240 : interval === '5m' ? 288 : interval === '15m' ? 192 : interval === '1h' ? 168 : 180;
    const barMs = { '1m': 60_000, '5m': 300_000, '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 }[interval];
    const pages = getPublicClient().listPerpsCandles({
      instrumentId: market.instrumentId!,
      interval: intervalMap[interval],
      start: Date.now() - limit * barMs,
    });
    const candles: Candle[] = [];
    for await (const page of pages) {
      candles.push(...page.items.map(perpsCandleToCandle));
      if (candles.length >= limit) break;
    }
    return candles.sort((a, b) => a.time - b.time).slice(-limit);
  },

  getBalance: async (_token: string) => {
    const session = requireSession();
    const portfolio = await session.fetchPortfolio();
    return portfolioToWallet(portfolio);
  },

  getPositions: async (_token: string) => {
    const session = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const portfolio = await session.fetchPortfolio();
    return portfolioToPositions(portfolio, marketsCache);
  },

  getOpenOrders: async (_token: string) => {
    const session = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const orders = await session.fetchOpenOrders();
    return orders.map((o) => {
      const market = marketsCache.find((m) => m.instrumentId === o.instrumentId);
      return perpsOrderToOrder(o, market?.id ?? String(o.instrumentId));
    });
  },

  getOrders: async (_token: string) => api.getOrderHistory(_token, Date.now() - 30 * 86_400_000, Date.now()),

  /** Terminal orders in an explicit time window, sourced from the authenticated Perps account. */
  getOrderHistory: async (_token: string, start: number, end: number, marketId?: string) => {
    const session = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const market = marketId ? marketById(marketId) : undefined;
    const orders = await session.fetchOrders({ start, end, ...(market ? { instrumentId: market.instrumentId } : {}) });
    for (const o of orders) reportOrderEvidence(_token, o.id, o.clientOrderId);
    return orders
      .map((order) => {
        const instrument = marketsCache.find((candidate) => candidate.instrumentId === order.instrumentId);
        return perpsOrderToOrder(order, instrument?.id ?? String(order.instrumentId));
      })
      .filter((order) => !['open', 'partial', 'pending'].includes(order.status))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  },

  getFills: async (_token: string) => {
    const session = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const fills: Fill[] = [];
    for await (const page of session.listFills()) {
      for (const f of page.items) {
        const market = marketsCache.find((m) => m.instrumentId === f.instrumentId);
        fills.push(perpsFillToFill(f, market?.id ?? String(f.instrumentId)));
        if (f.builder && f.builder.address.toLowerCase() === useBuilderFee.getState().settings?.builderAddress.toLowerCase()) reportOrderEvidence(_token, f.orderId, undefined, f.builder, f.tradeId);
      }
      if (fills.length >= FILLS_PAGE_CAP) break;
    }
    return fills.slice(0, FILLS_PAGE_CAP);
  },

  /** One authoritative, cursor-paginated page of Perps fills for the active account. */
  getFillPage: async (_token: string, cursor?: string) => {
    const session = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const page = await session.listFills(cursor ? { cursor: cursor as never } : {}).firstPage();
    return {
      fills: page.items.map((fill) => {
        const market = marketsCache.find((candidate) => candidate.instrumentId === fill.instrumentId);
        return perpsFillToFill(fill, market?.id ?? String(fill.instrumentId));
      }),
      nextCursor: page.nextCursor,
      limitReached: Boolean(page.limitReached),
    };
  },

  /**
   * Fills for the trade journal over a date range (newest first). Stops after
   * 20 pages; `truncated` says whether older fills in the range were left out.
   */
  getFillsSince: async (_token: string, days: number): Promise<{ fills: Fill[]; truncated: boolean }> => {
    const session = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const fills: Fill[] = [];
    let pages = 0;
    let truncated = false;
    for await (const page of session.listFills({ start: Date.now() - days * 86_400_000 })) {
      for (const f of page.items) {
        const market = marketsCache.find((m) => m.instrumentId === f.instrumentId);
        fills.push(perpsFillToFill(f, market?.id ?? String(f.instrumentId)));
      }
      if (++pages >= 20) { truncated = !!page.items.length; break; }
    }
    return { fills, truncated };
  },

  /** Public funding rate history for a market, oldest first (hourly on Polymarket Perps). */
  getFundingHistory: async (id: string, days = 7): Promise<{ timestamp: number; rate: number }[]> => {
    if (marketsCache.length === 0) await loadMarkets();
    const market = marketById(id);
    const out: { timestamp: number; rate: number }[] = [];
    let pages = 0;
    for await (const page of getPublicClient().listPerpsFundingHistory({ instrumentId: market.instrumentId!, start: Date.now() - days * 86_400_000 })) {
      for (const r of page.items) {
        const rate = parseFloat(String(r.fundingRate));
        if (Number.isFinite(rate)) out.push({ timestamp: Number(r.timestamp), rate });
      }
      if (++pages >= 10) break;
    }
    return out.sort((a, b) => a.timestamp - b.timestamp);
  },

  getLedger: async (_token: string): Promise<LedgerEntry[]> => {
    const session = requireSession();
    const entries: LedgerEntry[] = [];
    for await (const page of session.listDeposits()) {
      for (const d of page.items) entries.push(perpsDepositToLedgerEntry(d));
    }
    for await (const page of session.listWithdrawals()) {
      for (const w of page.items) entries.push(perpsWithdrawalToLedgerEntry(w));
    }
    return entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  },

  /**
   * Funding payments in the last `days` (docs: GET /v1/account/funding, 100 per
   * page). Capped at FUNDING_PAGE_CAP pages; `truncated` says when the cap was
   * hit so totals can be labelled as partial instead of shown as complete.
   */
  getFundingPayments: async (_token: string, days = 30): Promise<{ payments: FundingPayment[]; truncated: boolean }> => {
    const session = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const start = Date.now() - days * 24 * 60 * 60 * 1000;
    const payments: FundingPayment[] = [];
    let pages = 0;
    let truncated = false;
    for await (const page of session.listFundingPayments({ start })) {
      for (const p of page.items) {
        const market = marketsCache.find((m) => m.instrumentId === p.instrumentId);
        payments.push(perpsFundingPaymentToFundingPayment(p, market?.id ?? String(p.instrumentId)));
      }
      if (++pages >= FUNDING_PAGE_CAP) { truncated = true; break; }
    }
    const unique = new Map(payments.map((p) => [p.id, p]));
    return { payments: [...unique.values()].sort((a, b) => b.timestamp.localeCompare(a.timestamp)), truncated };
  },

  getHistory: async (token: string) => {
    const [fills, funding] = await Promise.all([
      api.getFills(token),
      api.getFundingPayments(token, 30),
    ]);
    return { fills, funding: funding.payments, fundingTruncated: funding.truncated };
  },

  /** Re-check fee approval and repair a stale/missing attributed session without placing an order. */
  verifyOrderAttribution: async () => {
    await prepareOrderSession();
    const state = useBuilderFee.getState();
    if (state.selfBuilderAccount) {
      throw new TradingError('The PerpsX builder account cannot trade through its own attribution', 'BUILDER_SELF_ACCOUNT');
    }
    const gate = builderFeeOrderGate(state, false);
    if (gate === 'approval-required') {
      throw new TradingError('Builder fee approval required', 'FEE_APPROVAL');
    }
    if (gate === 'approval-status-unavailable') {
      throw new TradingError('Builder approval status could not be verified', 'BUILDER_APPROVAL_STATUS');
    }
    if (gate === 'attribution-unavailable') {
      throw new TradingError('PerpsX builder attribution is unavailable; new orders are paused', 'ATTRIBUTION_UNAVAILABLE');
    }
    // This method intentionally does not submit or sign an order.
  },

  /**
   * Scale (ladder) orders: GTC limit legs posted as one `postOrders` command.
   * Returns which legs the venue accepted. Signed once: never retried, since a
   * retry could post the ladder twice.
   */
  placeScaleOrders: async (_token: string, input: {
    marketId: string; side: 'buy' | 'sell'; legs: { price: number; size: number }[];
    leverage: number; marginMode: 'isolated' | 'cross'; postOnly: boolean; reduceOnly: boolean;
  }) => {
    const session = await prepareOrderSession();
    assertOrderSubmissionAllowed({ reduceOnly: input.reduceOnly });
    await assertGeoOrderAllowed(input.reduceOnly);
    if (marketsCache.length === 0) await loadMarkets(true);
    let market = marketById(input.marketId);
    if (isStaleTicker(market.tickerTimestamp)) {
      await loadMarkets(true);
      market = marketById(input.marketId);
      if (isStaleTicker(market.tickerTimestamp)) throw new TradingError('Market data is stale. Refresh before submitting.', 'PRE_SUBMISSION_FAILURE');
    }
    const pd = market.priceDecimals ?? 2;
    const qd = market.quantityDecimals ?? 4;
    const [portfolio, currentOrders] = await Promise.all([
      session.fetchPortfolio(),
      session.fetchOpenOrders(),
    ]);
    const wallet = portfolioToWallet(portfolio);
    let exposure = exposureFor(
      market,
      portfolioToPositions(portfolio, marketsCache),
      currentOrders.map((current) => {
        const currentMarket = marketsCache.find((candidate) => candidate.instrumentId === current.instrumentId);
        return perpsOrderToOrder(current, currentMarket?.id ?? String(current.instrumentId));
      }),
    );
    const settings = useBuilderFee.getState().settings;
    if (!settings) throw new TradingError('Builder settings unavailable', 'ATTRIBUTION_UNAVAILABLE');
    const feeSchedule = await optionalFeeSchedule();
    let availableOrderMargin = wallet.availableBalance;
    const scaleOrders = input.legs.map((leg) => {
      const order: PlaceOrderRequest = {
        marketId: input.marketId,
        side: input.side,
        type: 'limit',
        price: leg.price,
        size: leg.size,
        leverage: input.leverage,
        marginMode: input.marginMode,
        timeInForce: 'GTC',
        postOnly: input.postOnly,
        reduceOnly: input.reduceOnly,
      };
      validateOrderPreTrade(order, market, wallet, leg.price, exposure);
      const quantityText = formatPerpsDecimal(leg.size, qd, 'down');
      const quantity = parseFloat(quantityText);
      const notional = quantity * leg.price;
      if (!input.reduceOnly) {
        const costs = estimateOrderCosts(market, notional, Number(settings.feeRate), feeSchedule);
        const requiredMargin = calcInitialMargin(notional, input.leverage) + (costs?.total ?? notional * Number(settings.feeRate));
        if (requiredMargin > availableOrderMargin) {
          throw new TradingError(
            `Insufficient margin — the scale order needs $${requiredMargin.toFixed(2)} more available margin`,
            'INSUFFICIENT_MARGIN',
          );
        }
        availableOrderMargin -= requiredMargin;
      }
      exposure = {
        ...exposure,
        restingBuy: exposure.restingBuy + (input.side === 'buy' ? quantity : 0),
        restingSell: exposure.restingSell + (input.side === 'sell' ? quantity : 0),
        restingCount: exposure.restingCount + 1,
      };
      return { leg, quantity, quantityText };
    });
    await ensureMarketLeverage(session, { instrumentId: market.instrumentId!, leverage: input.leverage, crossMargin: input.marginMode === 'cross' });
    const orders = scaleOrders.map(({ leg, quantityText }) => ({
      instrumentId: market.instrumentId!,
      side: input.side === 'buy' ? OrderSide.BUY : OrderSide.SELL,
      price: formatLimitOrderPrice(input.side, leg.price, pd),
      quantity: quantityText,
      timeInForce: PerpsTimeInForce.GTC as const,
      postOnly: input.postOnly,
      reduceOnly: input.reduceOnly,
      clientOrderId: newClientOrderId(),
    }));
    await refreshBuilderApproval(session);
    assertOrderSubmissionAllowed({ reduceOnly: input.reduceOnly });
    await assertGeoOrderAllowed(input.reduceOnly);
    checkSigningSession(session, settings);
    const acks = await runSignedOnce('Scale orders', () => session.postOrders({ orders }));
    const accepted = acks.filter((a) => a.status === 'ok').length;
    const errors = acks.filter((a) => a.status !== 'ok').map((a) => a.error ?? 'rejected');
    logAudit('order.place', `Scale ${input.side} ${input.legs.length} legs on ${market.symbol}: ${accepted} accepted`, { ok: accepted > 0 });
    acks.forEach((a, i) => {
      const leg = input.legs[i];
      if (!leg) return;
      trackActivity(_token, a.status === 'ok'
        ? { type: 'order_placed', ref: placedRef(orders[i].clientOrderId, a.orderId, Number(settings.feeRate)), market: market.symbol, side: input.side, notionalUsd: leg.size * leg.price }
        : { type: 'order_failed', ref: `of:${orders[i].clientOrderId}`, market: market.symbol, reason: 'rejected' });
    });
    window.dispatchEvent(new CustomEvent('perpsx:orders'));
    return { accepted, rejected: errors.length, errors };
  },

  placeOrder: async (_token: string, order: PlaceOrderRequest) => {
    let session = requireSession();
    let clientOrderId: string | null = null;
    let fingerprint: string | null = null;
    let orderCommandSent = false;
    const diagnostic: {
      instrumentId?: number; collateral?: number; requiredMargin?: number; platformFee?: number;
      builderRate?: number; approved?: boolean | null;
    } = {};
    try {
      session = await prepareOrderSession();
      assertOrderSubmissionAllowed({ reduceOnly: order.reduceOnly });
      await assertGeoOrderAllowed(order.reduceOnly ?? false);
      if (marketsCache.length === 0) await loadMarkets(true);
      let market = marketById(order.marketId);
      diagnostic.instrumentId = market.instrumentId;
      if (isStaleTicker(market.tickerTimestamp)) {
        await loadMarkets(true);
        market = marketById(order.marketId);
        if (isStaleTicker(market.tickerTimestamp)) {
          throw new TradingError('Market data is stale. Refresh before submitting.', 'PRE_SUBMISSION_FAILURE');
        }
      }

      if (order.postOnly && order.type === 'market') {
        throw new TradingError('Post-only applies to GTC limit orders only', 'VALIDATION');
      }

      let book = null;
      try {
        book = await withRetry(
          () => getPublicClient().fetchPerpsBook({
            instrumentId: market.instrumentId!,
            depth: 10 as const,
          }),
          { retries: 2, baseDelayMs: 400 },
        );
      } catch {
        /* optional — market orders fall back to mark */
      }
      // The optional book lookup may have opened the shared cooldown. A missing
      // book can use the mark price, but a known rate limit must still stop the
      // signed order from being sent.
      assertOrderSubmissionAllowed({ reduceOnly: order.reduceOnly });

      const refPrice = order.type === 'limit' && order.price
        ? order.price
        : parseFloat(aggressiveLimitPrice(order.side, book, market.markPrice, market.priceDecimals ?? 2));

      const [portfolio, currentOrders] = await Promise.all([
        session.fetchPortfolio(),
        session.fetchOpenOrders(),
      ]);
      assertOrderSubmissionAllowed({ reduceOnly: order.reduceOnly });
      const wallet = portfolioToWallet(portfolio);
      const positions = portfolioToPositions(portfolio, marketsCache);
      const openOrders = currentOrders.map((current) => {
        const currentMarket = marketsCache.find((candidate) => candidate.instrumentId === current.instrumentId);
        return perpsOrderToOrder(current, currentMarket?.id ?? String(current.instrumentId));
      });
      validateOrderPreTrade(order, market, wallet, refPrice, exposureFor(market, positions, openOrders));
      const settings = useBuilderFee.getState().settings;
      if (!settings) throw new TradingError('Builder settings unavailable', 'ATTRIBUTION_UNAVAILABLE');
      const costs = estimateOrderCosts(market, order.size * refPrice, Number(settings.feeRate), await optionalFeeSchedule());
      Object.assign(diagnostic, {
        collateral: wallet.availableBalance, requiredMargin: calcInitialMargin(order.size * refPrice, order.leverage),
        platformFee: costs?.platformFee, builderRate: Number(settings.feeRate), approved: useBuilderFee.getState().approved,
      });
      const estimatedFees = costs?.total ?? order.size * refPrice * Number(settings.feeRate);
      if (!order.reduceOnly && calcInitialMargin(order.size * refPrice, order.leverage) + estimatedFees > wallet.availableBalance) {
        throw new TradingError('Available collateral does not cover margin and estimated fees', 'INSUFFICIENT_MARGIN');
      }

      fingerprint = orderFingerprint(order);
      clientOrderId = reserveClientOrderId(fingerprint);

      const optimisticOrder: Order = {
        id: `pending-${clientOrderId}`,
        userId: _token,
        marketId: order.marketId,
        side: order.side,
        type: order.type,
        price: refPrice,
        size: order.size,
        filledSize: 0,
        leverage: order.leverage,
        marginMode: order.marginMode,
        timeInForce: order.timeInForce ?? 'GTC',
        postOnly: order.postOnly ?? false,
        reduceOnly: order.reduceOnly ?? false,
        status: 'pending',
        clientOrderId,
        sequence: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      useStore.getState().addPendingOrder(optimisticOrder);

      await ensureMarketLeverage(session, {
          instrumentId: market.instrumentId!,
          leverage: order.leverage,
          crossMargin: order.marginMode === 'cross',
      });

      const request = buildPlaceOrderRequest(market, order, book, clientOrderId);
      const hasTpSl = (order.takeProfitPrice != null && order.takeProfitPrice > 0)
        || (order.stopLossPrice != null && order.stopLossPrice > 0);
      // Recheck after all preflight reads/configuration and immediately before
      // crossing the point where the exchange may accept the order.
      await refreshBuilderApproval(session);
      assertOrderSubmissionAllowed({ reduceOnly: order.reduceOnly });
      await assertGeoOrderAllowed(order.reduceOnly ?? false);
      checkSigningSession(session, settings);
      orderCommandSent = true;
      const result = hasTpSl
        ? await session.placeOrder(request as PlacePerpsOrderWithTpSlRequest)
        : await session.placeOrder(request as PlacePerpsOrderRequest);
      const perpsOrder = result.order;
      if ('tpSl' in result && result.tpSl) recordTriggers(_token, result.tpSl, market.symbol, Number(settings.feeRate));
      const mapped = perpsOrderToOrder(perpsOrder, order.marketId);
      // An order update can itself be a terminal rejection. Do not report it
      // as a successful placement merely because the SDK returned normally.
      if (mapped.status === 'rejected' && mapped.filledSize === 0) {
        throw normalizeTradingError({ name: 'RequestRejectedError', status: 200, code: mapped.venueStatus, message: mapped.venueStatus });
      }
      if (mapped.status === 'unknown') {
        throw new TradingError('The exchange order status is unknown', 'INDETERMINATE');
      }
      releaseClientOrderId(fingerprint);
      useStore.getState().reconcilePendingOrder(clientOrderId, mapped);
      logAudit(
        'order.place',
        `${order.side} ${order.size} ${market.symbol} @ ${order.type}`,
        { wallet: _token, ok: true },
      );
      trackActivity(_token, { type: 'order_placed', ref: placedRef(clientOrderId, mapped.id, diagnostic.builderRate), market: market.symbol, side: order.side, notionalUsd: order.size * refPrice,
        reason: mapped.status === 'partial' ? 'partial' : undefined });
      const attributionConfirmed = acknowledgedBuilderMatches(perpsOrder.builder, settings);
      if (!attributionConfirmed) {
        // The exchange already accepted this order. Never retry it or present it as rejected.
        const report = orderRejectionDiagnostic({
          order, ...diagnostic, clientOrderId, submitted: true,
          error: { code: 'builder_ack_unconfirmed', message: 'builder_ack_unconfirmed' },
        });
        void fetch('/api/trading/diagnostics', {
          method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(report), keepalive: true,
        }).catch(() => {});
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('perpsx:orders'));
      }
      return {
        order: mapped,
        fills: [] as Fill[],
        trades: [] as Trade[],
        message: orderStatusMessage(String(perpsOrder.status), mapped.filledSize, mapped.size)
          + (attributionConfirmed ? '' : ' · Builder attribution unconfirmed; contact support.'),
      };
    } catch (err) {
      const normalized = normalizeTradingError(err);
      const rejection = orderRejectionDiagnostic({
        order, ...diagnostic, clientOrderId, error: err, submitted: orderCommandSent,
      });
      // Diagnostics are best effort and must never delay or retry an order.
      void fetch('/api/trading/diagnostics', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(rejection), keepalive: true,
      }).catch(() => {});
      if (isRateLimitError(err) || normalized.code === 'RATE_LIMIT') {
        noteRateLimited(retryAfterSeconds(err));
      }
      if (!orderCommandSent && normalized.code === 'UNEXPECTED_RESPONSE') {
        logAudit('order.place', 'Pre-submit exchange check returned an unreadable response; no order sent', {
          wallet: _token,
          ok: false,
        });
        trackActivity(_token, { type: 'order_failed', ref: clientOrderId ? `of:${clientOrderId}` : undefined, reason: 'pre_submission_failure' });
        if (clientOrderId) useStore.getState().removePendingOrder(clientOrderId);
        if (fingerprint) releaseClientOrderId(fingerprint);
        throw new TradingError(normalized.message, 'PRE_SUBMISSION_FAILURE');
      }
      const outcomeMayBeUnknown = normalized.code === 'UNEXPECTED_RESPONSE'
        || normalized.code === 'INDETERMINATE'
        || normalized.code === 'NETWORK'
        || normalized.code === 'UNKNOWN';
      if (orderCommandSent && outcomeMayBeUnknown && clientOrderId && fingerprint) {
        // Once the signed command has been handed to the session, a transport
        // failure, timeout, or unrecognized SDK error does not prove that the
        // exchange rejected it. Reconcile by the same client order id before
        // showing a failure or freeing the id for a duplicate submission.
        let resolvedOrder: Order | undefined;
        try {
          // Query by cloid, not just Open Orders: market IOC orders are usually
          // terminal (filled, partially filled, or no-fill) by the time this
          // recovery runs, so they are absent from the open-order collection.
          // The exact order snapshot can lag its acknowledgement; the Perps
          // docs explicitly allow retrying this read when it is not available
          // immediately. Repeating this read is safe; never resend the order.
          for (let attempt = 0; attempt < 3 && !resolvedOrder; attempt++) {
            const exchangeOrders = await session.fetchOrders({ clientOrderId });
            const match = exchangeOrders.find((candidate) => candidate.clientOrderId === clientOrderId);
            if (match) {
              const matchedMarket = marketsCache.find((candidate) => candidate.instrumentId === match.instrumentId);
              const candidate = perpsOrderToOrder(match, matchedMarket?.id ?? String(match.instrumentId));
              if (candidate.status !== 'unknown') resolvedOrder = candidate;
            }
            if (!resolvedOrder && attempt < 2) {
              await new Promise((resolve) => setTimeout(resolve, 250 * (2 ** attempt)));
            }
          }
        } catch {
          // Keep the optimistic order and id reserved when exact status cannot be read.
        }

        if (resolvedOrder) {
          releaseClientOrderId(fingerprint);
          useStore.getState().reconcilePendingOrder(clientOrderId, resolvedOrder);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('perpsx:orders', { detail: resolvedOrder }));
          }
          if (resolvedOrder.status === 'rejected') {
            logAudit('order.place', 'Order rejected; recovered from exchange order lookup', {
              wallet: _token,
              ok: false,
            });
            trackActivity(_token, { type: 'order_failed', ref: `of:${clientOrderId}`, reason: 'rejected' });
            throw new TradingError('The exchange rejected this order', 'REJECTED');
          }
          logAudit('order.place', 'Order recovered from exchange order lookup', {
            wallet: _token,
            ok: true,
          });
          {
            const m = marketById(order.marketId);
            trackActivity(_token, { type: 'order_placed', ref: placedRef(clientOrderId, resolvedOrder.id, diagnostic.builderRate), market: m.symbol, side: order.side, notionalUsd: order.size * (order.price ?? m.markPrice),
              reason: resolvedOrder.status === 'partial' ? 'partial' : undefined });
          }
          return {
            order: resolvedOrder,
            fills: [] as Fill[],
            trades: [] as Trade[],
            message: orderStatusMessage(String(resolvedOrder.status), resolvedOrder.filledSize, resolvedOrder.size),
          };
        }

        // A session event may have already reconciled the pending entry while
        // the SDK was rejecting its ack. Otherwise leave it visibly pending;
        // do not generate a fresh client order id on the next identical submit.
        const pending = useStore.getState().pendingOrders.some(
          (candidate) => candidate.clientOrderId === clientOrderId,
        );
        if (!pending) {
          const market = marketById(order.marketId);
          const price = order.type === 'limit' && order.price ? order.price : market.markPrice;
          useStore.getState().addPendingOrder({
            id: `pending-${clientOrderId}`,
            userId: _token,
            marketId: order.marketId,
            side: order.side,
            type: order.type,
            price,
            size: order.size,
            filledSize: 0,
            leverage: order.leverage,
            marginMode: order.marginMode,
            timeInForce: order.timeInForce ?? 'GTC',
            postOnly: order.postOnly ?? false,
            reduceOnly: order.reduceOnly ?? false,
            status: 'pending',
            clientOrderId,
            sequence: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
        window.dispatchEvent(new CustomEvent('perpsx:orders'));
        void useStore.getState().refreshWallet();
        void useStore.getState().refreshPositions();
        void useStore.getState().refreshFills();
        logAudit('order.place', 'Order outcome indeterminate; client order id retained', {
          wallet: _token,
          ok: false,
        });
        trackActivity(_token, { type: 'order_failed', ref: `of:${clientOrderId}`, reason: 'indeterminate' });
        throw new TradingError(normalized.message, 'INDETERMINATE');
      }
      logAudit('order.place', normalized.message, { wallet: _token, ok: false });
      trackActivity(_token, { type: 'order_failed', ref: clientOrderId ? `of:${clientOrderId}` : undefined, reason: reasonOf(normalized) });
      if (clientOrderId) useStore.getState().removePendingOrder(clientOrderId);
      if (fingerprint) releaseClientOrderId(fingerprint);
      throw normalized;
    }
  },

  cancelOrder: async (_token: string, orderId: string) => {
    const session = requireSession();
    try {
      const result = await session.cancelOrder({ orderId: Number(orderId) as never });
      assertPerpsCancelAccepted(result);
      logAudit('order.cancel', `order ${orderId}`, { wallet: _token, ok: true });
      trackActivity(_token, { type: 'order_cancelled', ref: `oc:${orderId}` });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('perpsx:orders'));
      }
    } catch (err) {
      const normalized = normalizeTradingError(err);
      logAudit('order.cancel', normalized.message, { wallet: _token, ok: false });
      throw normalized;
    }
  },

  cancelAllOrders: async (_token: string, marketId?: string) => {
    const session = requireSession();
    try {
      if (marketId) {
        if (marketsCache.length === 0) await loadMarkets();
        const market = marketById(marketId);
        await session.cancelAllOrders({ instrumentId: market.instrumentId! });
      } else {
        await session.cancelAllOrders();
      }
      logAudit('order.cancel_all', marketId ? `market ${marketId}` : 'all markets', { wallet: _token, ok: true });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('perpsx:orders'));
      }
    } catch (err) {
      const normalized = normalizeTradingError(err);
      logAudit('order.cancel_all', normalized.message, { wallet: _token, ok: false });
      throw normalized;
    }
  },

  prepareProtectiveEdit: async () => { await protectiveSession(); },

  placePositionTpSl: async (
    _token: string,
    opts: { marketId: string; takeProfitPrice?: number; stopLossPrice?: number },
  ) => {
    assertBetaClientAction('new-risk');
    const original = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const market = marketById(opts.marketId);
    const priceDecimals = market.priceDecimals ?? 2;
    const tp = opts.takeProfitPrice != null && opts.takeProfitPrice > 0
      ? { triggerPrice: formatPerpsDecimal(opts.takeProfitPrice, priceDecimals) }
      : undefined;
    const sl = opts.stopLossPrice != null && opts.stopLossPrice > 0
      ? { triggerPrice: formatPerpsDecimal(opts.stopLossPrice, priceDecimals) }
      : undefined;
    if (!tp && !sl) throw new Error('Enter a take-profit and/or stop-loss price');

    const session = await protectiveSession();
    if (original.credentials.proxy !== session.credentials.proxy) throw new Error('Trading account changed');
    const instrumentId = market.instrumentId!;
    const result = tp && sl
      ? await session.placePositionTpSl({ instrumentId, takeProfit: tp, stopLoss: sl })
      : tp ? await session.placePositionTpSl({ instrumentId, takeProfit: tp })
      : await session.placePositionTpSl({ instrumentId, stopLoss: sl! });
    recordTriggers(_token, result.tpSl, market.symbol, Number(session.builderAttribution?.feeRate));
    return result;
  },

  /**
   * Close all or part of a position. Market closes are reduce-only IOC with the
   * user's slippage limit; `limitPrice` instead rests a reduce-only GTC order.
   * Partial sizes round down to the market's lot precision.
   */
  closePosition: async (token: string, positionId: string, opts: { pct?: number; limitPrice?: number } = {}) => {
    const positions = await api.getPositions(token);
    const pos = positions.find((p) => p.id === positionId);
    if (!pos) throw new Error('Position not found');
    if (marketsCache.length === 0) await loadMarkets();
    const market = marketById(pos.marketId);
    const size = closeQuantity(pos.size, opts.pct ?? 1, market?.quantityDecimals ?? 4, opts.pct != null && opts.pct < 1 ? market?.minOrderSize ?? 0 : 0);
    const side = pos.side === 'long' ? 'sell' : 'buy';
    const settings = loadSettings(token);
    return api.placeOrder(token, {
      marketId: pos.marketId,
      side,
      type: opts.limitPrice ? 'limit' : 'market',
      ...(opts.limitPrice ? { price: opts.limitPrice, timeInForce: 'GTC' as const } : { maxSlippagePct: settings.trading.maxSlippagePct || 1 }),
      size,
      leverage: pos.leverage,
      marginMode: pos.marginMode,
      reduceOnly: true,
    });
  },

  /** Dead-man switch: cancel all open orders at `cancelAt` unless re-armed (one-shot; ≥5s ahead). */
  armAutoCancel: async (cancelAt: number) => {
    await requireSession().armAutoCancel({ cancelAt });
  },
  disarmAutoCancel: async () => {
    await requireSession().disarmAutoCancel();
  },
  autoCancelStatus: async () => {
    const s = await requireSession().fetchAutoCancelStatus();
    return { deadline: s.deadline == null ? null : Number(s.deadline), triggered: s.triggered, dailyLimit: s.dailyLimit, nextReset: Number(s.nextReset) };
  },

  /** Add (positive) or remove (negative) isolated margin on a position. */
  updateMargin: async (_token: string, marketId: string, amount: number) => {
    assertBetaClientAction('new-risk');
    const session = requireSession();
    if (marketsCache.length === 0) await loadMarkets();
    const market = marketById(marketId);
    if (!market?.instrumentId) throw new Error('Unknown market');
    if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter an amount to add or remove');
    // Signed by the session: not retried automatically.
    await runSignedOnce('Margin update', () => session.updateMargin({
      instrumentId: market.instrumentId!,
      amount: formatPerpsDecimal(amount, 6, amount > 0 ? 'down' : 'up'),
    }));
    logAudit('margin.update', `${amount > 0 ? '+' : ''}${amount} pUSD isolated margin on ${market.symbol}`, { ok: true });
  },

  deposit: async (_token: string, amount: number, onProgress?: (msg: string) => void, expectedPolymarketWallet?: string, intent?: string) => {
    assertBetaClientAction('new-risk');
    assertFundingRecoveryStorage();
    const session = requireSession();
    // Gasless through the funding client for Deposit Wallet accounts; otherwise
    // the trading client (own-wallet accounts pay Polygon gas).
    const funding = await getFundingClientForActiveAccount().catch(() => null);
    const client = funding ?? requireSecureClient();
    if (expectedPolymarketWallet) assertFundingWallet(expectedPolymarketWallet, String(client.account.wallet));

    try {
      validateDepositAmount(amount);

      const depositAmount = pusdToBaseUnits(amount);
      const fundingWallet = client.account.wallet;
      const priorAttempt = getDirectFundingAttempt(fundingWallet, 'deposit');
      if (priorAttempt) {
        let priorHash = priorAttempt.reference;
        if (!priorHash && !priorAttempt.id) {
          priorHash = await findRecentDeposit(session, BigInt(priorAttempt.amountBase), priorAttempt.startedAt) ?? undefined;
          if (priorHash) saveDirectFundingAttempt({ ...priorAttempt, reference: priorHash });
        }
        if (priorHash) {
          const priorRecord = await findDeposit(session, priorHash);
          const priorStatus = priorRecord?.status == null ? 'unknown' : String(priorRecord.status).toLowerCase();
          if (priorStatus === 'confirmed') {
            await journal({ ...priorAttempt, reference: priorHash }, 'confirmed');
            throw new FundingOutcomeError('Your previous deposit is confirmed. Check your Perps balance and Activity before starting another deposit.', false);
          }
        }
        throw new IndeterminateResultError('Previous deposit status', new Error('The previous signed deposit is still unresolved. Check Activity or contact support before submitting another deposit.'));
      }
      const tokenAddress = PUSD_ADDRESS;
      const spenderAddress = PERPS_DEPOSIT_ADDRESS;
      const approved = await ensureExactAllowance(depositAmount, () => publicClientFor(polygon).readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [client.account.wallet, spenderAddress],
      }), async (exactAmount) => {
        if (session !== requireSession()) throw new Error('Account changed before approval');
        onProgress?.(`Approve ${amount} pUSD for this Perps deposit…`);
        // A one-time, exact allowance for this deposit. Do not request the SDK's
        // broader trading setup (17 approvals, including MAX_UINT allowances).
        await runSignedOnce('Deposit approval', async () => {
          const approval = await client.approveErc20({
            amount: exactAmount,
            tokenAddress,
            spenderAddress,
            metadata: 'Approve pUSD for this Perps deposit',
          });
          await approval.wait();
        });
      });
      if (approved) onProgress?.('Deposit approval confirmed');

      onProgress?.('Confirm the deposit in your wallet…');
      trackActivity(_token, { type: 'deposit_started', ref: `deposit-start:${Date.now()}`, notionalUsd: amount });
      // Signed: a retry would sign a second deposit that can also be applied.
      const id = crypto.randomUUID();
      const attempt = { id, intent: intent ?? id, wallet: fundingWallet, kind: 'deposit' as const, amountBase: depositAmount.toString(), startedAt: Date.now() };
      if (session !== requireSession()) throw new Error('Account changed. Review the transfer again.');
      await journal(attempt, 'reserved');
      if (session !== getActiveSession()) {
        await journal(attempt, 'cancelled');
        throw new Error('Account changed before submission');
      }
      let handle: Awaited<ReturnType<typeof client.depositToPerps>>;
      try {
        handle = await runSignedOnce('Deposit', () => client.depositToPerps({
          amount: depositAmount,
          metadata: 'PerpsX deposit',
        }));
      } catch (err) {
        if (isUserRejection(err)) { await journal(attempt, 'cancelled'); throw err; }
        throw new IndeterminateResultError('Deposit', err);
      }
      onProgress?.('Waiting for on-chain confirmation…');
      let transactionHash: string;
      try {
        ({ transactionHash } = await handle.wait());
      } catch (err) {
        // Once the signed deposit has been accepted by the SDK, a wait/RPC
        // failure cannot prove that it failed. Never invite a second deposit.
        throw new IndeterminateResultError('Deposit confirmation', err);
      }
      await journal({ ...attempt, reference: String(transactionHash) }, 'submitted');
      try {
        // wait() only confirms the chain transaction; Perps credits the account
        // afterwards (docs: perps/fund-your-account). Match this deposit by its
        // hash instead of inferring it from a balance change, which PnL also moves.
        const deadline = Date.now() + 180_000;
        while (Date.now() < deadline) {
          let record: Awaited<ReturnType<typeof findDeposit>>;
          try {
            record = await findDeposit(session, transactionHash);
          } catch (err) {
            throw new IndeterminateResultError('Deposit status', err);
          }
          if (record) {
            const status = String(record.status).toLowerCase();
            if (status === 'confirmed') {
              await journal({ ...attempt, reference: String(transactionHash) }, 'confirmed');
              onProgress?.('Deposit credited');
              logAudit('deposit', `+${amount} pUSD credited`, { wallet: _token, ok: true });
              trackActivity(_token, { type: 'deposit', ref: `dep:${String(transactionHash)}`, notionalUsd: Number(amount) });
              const wallet = await api.getBalance(_token).catch(() => null);
              return { wallet, settled: true as boolean, transactionHash: String(transactionHash) };
            }
            if (status === 'removed') {
              throw new FundingOutcomeError(
                'A chain reorganization removed the deposit transaction. Check your wallet balance and Activity before depositing again.',
                false,
              );
            }
            onProgress?.(`Confirming deposit · ${record.confirmations}/${record.requiredConfirmations} confirmations`);
          } else {
            onProgress?.('Waiting for Perps to register the deposit…');
          }
          await new Promise((r) => setTimeout(r, 4000));
        }
        logAudit('deposit', `+${amount} pUSD sent on-chain — credit pending`, { wallet: _token, ok: true });
        onProgress?.('Sent on-chain. Perps has not credited it yet; track it in Activity.');
        const wallet = await api.getBalance(_token).catch(() => null);
        return { wallet, settled: false as boolean, transactionHash: String(transactionHash) };
      } catch (err) {
        // Keep the persisted operation guard until confirmed or definitely
        // rejected; a status or account-data outage is not a failed deposit.
        if (err instanceof IndeterminateResultError) throw err;
        if (err instanceof FundingOutcomeError && !err.retryable) throw err;
        throw err;
      }
    } catch (err) {
      const normalized = normalizeFundingError(err);
      if (!(normalized instanceof IndeterminateResultError) && !(normalized instanceof FundingOutcomeError && !normalized.retryable)) {
        trackActivity(_token, { type: 'deposit_failed', reason: reasonOf(normalized) });
      }
      logAudit('deposit', normalized.message, { wallet: _token, ok: false });
      throw normalized;
    }
  },

  depositOnChain: async (token: string, _txHash: string) => api.getBalance(token),

  withdraw: async (_token: string, amount: number, onProgress?: (msg: string) => void, expectedPolymarketWallet?: string, intent?: string) => {
    assertBetaClientAction('recovery');
    assertFundingRecoveryStorage();
    const session = requireSession();
    const client = requireSecureClient();
    if (expectedPolymarketWallet) assertFundingWallet(expectedPolymarketWallet, String(client.account.wallet));
    const before = await api.getBalance(_token);

    try {
      // `withdrawable` already reflects the 10% reserve on open-position notional.
      validateWithdrawAmount(amount, before.withdrawable ?? 0);
      if (before.inLiquidation) throw new Error('Withdrawals are unavailable during liquidation.');
      const baseUnits = pusdToBaseUnits(amount, 'down');
      const fundingWallet = client.account.wallet;
      const priorAttempt = getDirectFundingAttempt(fundingWallet, 'withdraw');
      if (priorAttempt) {
        let priorId = priorAttempt.reference;
        if (!priorId && !priorAttempt.id) {
          priorId = await findRecentWithdrawal(session, BigInt(priorAttempt.amountBase), priorAttempt.startedAt) ?? undefined;
          if (priorId) saveDirectFundingAttempt({ ...priorAttempt, reference: priorId });
        }
        if (priorId) {
          const priorRecord = await findWithdrawal(session, priorId, priorAttempt.startedAt);
          const priorStatus = priorRecord?.status == null ? 'unknown' : String(priorRecord.status).toLowerCase();
          if (priorStatus === 'confirmed' || priorStatus === 'failed') {
            await journal({ ...priorAttempt, reference: priorId }, priorStatus === 'confirmed' ? 'confirmed' : 'failed');
            throw new FundingOutcomeError(
              priorStatus === 'confirmed'
                ? 'Your previous withdrawal is confirmed. Check your wallet and Activity before starting another withdrawal.'
                : 'Your previous withdrawal failed and was credited back. Review Activity before trying again.',
              false,
            );
          }
        }
        throw new IndeterminateResultError('Previous withdrawal status', new Error('The previous signed withdrawal is still unresolved. Check Activity or contact support before submitting another withdrawal.'));
      }

      onProgress?.('Confirm the withdrawal in your wallet…');
      trackActivity(_token, { type: 'withdrawal_started', ref: `withdrawal-start:${Date.now()}`, notionalUsd: amount });
      const since = Date.now();
      // Signed: never retried — see runSignedOnce.
      const id = crypto.randomUUID();
      const attempt = { id, intent: intent ?? id, wallet: fundingWallet, kind: 'withdraw' as const, amountBase: baseUnits.toString(), startedAt: since };
      if (session !== requireSession()) throw new Error('Account changed. Review the transfer again.');
      await journal(attempt, 'reserved');
      try {
        const latest = await api.getBalance(_token);
        validateWithdrawAmount(amount, latest.withdrawable ?? 0);
        if (latest.inLiquidation || session !== requireSession()) throw new Error('Account risk or identity changed. Review the withdrawal again.');
      } catch (err) {
        await journal(attempt, 'cancelled');
        throw err;
      }
      let withdrawalId: string;
      try {
        withdrawalId = String(await runSignedOnce('Withdrawal', () => client.withdrawFromPerps({ amount: baseUnits })));

      } catch (err) {
        if (isUserRejection(err)) { await journal(attempt, 'cancelled'); throw err; }
        throw new IndeterminateResultError('Withdrawal', err);
      }
      await journal({ ...attempt, reference: withdrawalId }, 'submitted');

      // Track this withdrawal by the id the SDK returns. Statuses per
      // docs: perps/account-management#withdrawals.
      const deadline = Date.now() + 180_000;
      while (Date.now() < deadline) {
        let record: Awaited<ReturnType<typeof findWithdrawal>>;
        try {
          record = await findWithdrawal(session, String(withdrawalId), since);
        } catch (err) {
          // The withdrawal ID is already known; a status API outage is not a
          // failed withdrawal and must not make the user submit another one.
          throw new IndeterminateResultError(`Withdrawal #${withdrawalId} status`, err);
        }
        if (record) {
          const status = String(record.status).toLowerCase();
          if (status === 'confirmed') {
            await journal({ ...attempt, reference: withdrawalId }, status);
            onProgress?.('Withdrawal sent to your wallet');
            logAudit('withdraw', `-${amount} pUSD sent`, { wallet: _token, ok: true });
            trackActivity(_token, { type: 'withdrawal', ref: `wd:${String(withdrawalId)}`, notionalUsd: Number(amount) });
            const wallet = await api.getBalance(_token).catch(() => null);
            return { wallet, settled: true as boolean, withdrawalId: String(withdrawalId) };
          }
          if (status === 'failed') {
            await journal({ ...attempt, reference: withdrawalId }, status);
            throw new FundingOutcomeError(
              'The withdrawal could not be executed on-chain and was reverted. The amount was credited back to your Perps account.',
              true,
            );
          }
          if (status === 'removed') {
            throw new FundingOutcomeError(
              'A chain reorganization removed the withdrawal transaction. Check your wallet and Activity before withdrawing again.',
              false,
            );
          }
          onProgress?.(record.hash
            ? `Confirming withdrawal · ${record.confirmations}/${record.requiredConfirmations} confirmations`
            : 'Withdrawal accepted, waiting for the on-chain transaction…');
        } else {
          onProgress?.('Waiting for Perps to register the withdrawal…');
        }
        await new Promise((r) => setTimeout(r, 4000));
      }
      logAudit('withdraw', `-${amount} pUSD requested (#${withdrawalId}) — still pending`, { wallet: _token, ok: true });
      onProgress?.(`Withdrawal #${withdrawalId} is still pending; track it in Activity.`);
      const wallet = await api.getBalance(_token).catch(() => null);
      return { wallet, settled: false as boolean, withdrawalId: String(withdrawalId) };
    } catch (err) {
      const normalized = normalizeFundingError(err, 'withdraw');
      if (!(normalized instanceof IndeterminateResultError) && !(normalized instanceof FundingOutcomeError && !normalized.retryable)) {
        trackActivity(_token, { type: 'withdrawal_failed', reason: reasonOf(normalized) });
      }
      logAudit('withdraw', normalized.message, { wallet: _token, ok: false });
      throw normalized;
    }
  },

  getAlgoBots: async (_token: string): Promise<AlgoBot[]> => [],
  createAlgoBot: async (_token: string, _bot: { name: string; type: string; marketId: string; config: Record<string, unknown> }): Promise<AlgoBot> => {
    throw new Error('Algo bots not available on Polymarket mainnet');
  },
  deleteAlgoBot: async (_token: string, _id: string) => { throw new Error('Algo bots not available on Polymarket mainnet'); },
  setBotStatus: async (_token: string, _id: string, _status: 'active' | 'paused' | 'stopped'): Promise<AlgoBot> => {
    throw new Error('Algo bots not available on Polymarket mainnet');
  },
};

/**
 * Funding primitives used by the bridge flows (lib/bridge/flows.ts). They act
 * on the resolved Polymarket ACCOUNT wallet from the secure client, never on
 * the connected EOA by assumption.
 */
export const fundingApi = {
  /** The Polymarket wallet this session trades and funds as. */
  polymarketWallet(): string | null {
    try { return String(requireSecureClient().account.wallet); } catch { return null; }
  },

  /** pUSD from the Polymarket wallet to `to`, signed by the account's owner signer. Resolves with the tx hash. */
  async transferPusd(to: string, amountBase: bigint, sponsorshipGrant: string | null | undefined, expectedPolymarketWallet: string, intent: string): Promise<string> {
    assertBetaClientAction('recovery');
    const client = (await getFundingClientForActiveAccount().catch(() => null)) ?? requireSecureClient();
    if (expectedPolymarketWallet) assertFundingWallet(expectedPolymarketWallet, String(client.account.wallet));
    // Signed: never retried (a retry could send twice).
    const attempt = { id: crypto.randomUUID(), kind: 'handoff' as const, wallet: expectedPolymarketWallet,
      intent, amountBase: amountBase.toString(), startedAt: Date.now() };
    await journal(attempt, 'reserved');
    if (fundingApi.polymarketWallet()?.toLowerCase() !== expectedPolymarketWallet.toLowerCase()) {
      await journal(attempt, 'cancelled');
      throw new Error('Account changed. Review your withdrawal again.');
    }
    setFundingWithdrawalGrant(sponsorshipGrant ?? null);
    try {
      const handle = await runSignedOnce('Transfer to bridge', () => client.transferErc20({
        amount: amountBase,
        recipientAddress: to,
        // pUSD collateral token (docs: perps/fund-your-account).
        tokenAddress: PUSD_ADDRESS,
        metadata: 'PerpsX withdrawal to bridge',
      })).catch(async error => {
        if (isUserRejection(error)) await journal(attempt, 'cancelled');
        throw error;
      });
      const { transactionHash } = await handle.wait();
      await journal({ ...attempt, reference: String(transactionHash) }, 'submitted');
      logAudit('withdraw', `${Number(amountBase) / 1e6} pUSD sent to bridge ${to}`, { ok: true });
      return String(transactionHash);
    } finally { setFundingWithdrawalGrant(null); }
  },

  async depositStatus(hash: string): Promise<'confirmed' | 'pending' | 'removed' | 'unknown'> {
    const rec = await findDeposit(requireSession(), hash);
    if (!rec) return 'unknown';
    const s = String(rec.status).toLowerCase();
    return s === 'confirmed' || s === 'removed' ? s : 'pending';
  },

  async withdrawalStatus(id: string, since: number): Promise<'confirmed' | 'pending' | 'failed' | 'removed' | 'unknown'> {
    const rec = await findWithdrawal(requireSession(), id, since);
    if (!rec) return 'unknown';
    const s = String(rec.status).toLowerCase();
    return s === 'confirmed' || s === 'failed' || s === 'removed' ? s : 'pending';
  },

  async checkDirectFundingStatus(_token: string, kind: 'deposit' | 'withdraw'): Promise<'confirmed' | 'pending' | 'failed' | 'removed' | 'unknown'> {
    const session = requireSession();
    const wallet = requireSecureClient().account.wallet;
    const attempt = getDirectFundingAttempt(wallet, kind);
    if (!attempt) return 'unknown';
    let reference = attempt.reference;
    if (!reference && attempt.id) return 'unknown';
    if (!reference) {
      reference = (kind === 'deposit'
        ? await findRecentDeposit(session, BigInt(attempt.amountBase), attempt.startedAt)
        : await findRecentWithdrawal(session, BigInt(attempt.amountBase), attempt.startedAt)) ?? undefined;
      if (!reference) return 'unknown';
      saveDirectFundingAttempt({ ...attempt, reference });
    }
    const record = kind === 'deposit'
      ? await findDeposit(session, reference)
      : await findWithdrawal(session, reference, attempt.startedAt);
    if (!record) return 'unknown';
    const status = String(record.status).toLowerCase();
    if (status === 'confirmed') {
      await journal({ ...attempt, reference }, status);
      return 'confirmed';
    }
    if (kind === 'withdraw' && status === 'failed') {
      await journal({ ...attempt, reference }, status);
      return 'failed';
    }
    if (status === 'removed') return 'removed';
    return 'pending';
  },

  /** A Perps deposit of exactly this amount since `since`, for recovery after a refresh. */
  async findRecentDeposit(amountBase: bigint, since: number): Promise<string | null> {
    return findRecentDeposit(requireSession(), amountBase, since);
  },

  /** A Perps withdrawal of exactly this amount since `since`, for recovery after a refresh. */
  async findRecentWithdrawal(amountBase: bigint, since: number): Promise<string | null> {
    return findRecentWithdrawal(requireSession(), amountBase, since);
  },
};

export { getActiveSession };
