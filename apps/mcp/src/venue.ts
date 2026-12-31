/**
 * The Polymarket Perps layer.
 *
 * Market data and the order path are the web app's, not a second
 * implementation: instruments, books, candles, orders, fills and the portfolio
 * all come back through `apps/web/src/lib/polymarket/adapters.ts`, and order
 * requests are built by `apps/web/src/lib/polymarket/orders.ts`, so
 * quantization, significant-figure limits, status strings and margin maths
 * behave here exactly as they do in the browser.
 *
 * Nothing in this file invents a number. Every price, balance, position and
 * fill is read from the venue, and a read that fails raises rather than
 * returning a default.
 */
import {
  PerpsKlineInterval,
  createPublicClient,
  createSecureClient,
  type PerpsBook,
  type PerpsOrder,
  type PerpsPortfolio,
  type PerpsSession,
  type SecureClient,
  type Signer,
} from '@polymarket/client';
import type { Candle, Fill, FundingPayment, Market, Order, OrderBook, Position, Wallet } from '@polyperp/shared';
import {
  instrumentToMarket,
  perpsBookToOrderBook,
  perpsCandleToCandle,
  perpsFillToFill,
  perpsFundingPaymentToFundingPayment,
  perpsOrderToOrder,
  portfolioToPositions,
  portfolioToWallet,
  resolveMarketFromRoute,
} from '@/lib/polymarket/adapters';
import { SessionExpiredError, ToolError, toToolError } from './errors.js';
import { assertSessionLive, clobCredsOf, loadCredentials, perpsCredsOf, type StoredCredentials } from './credentials.js';
import { dailyNet, type DailyPnl } from './risk.js';
import { loadConfig } from './config.js';
import {
  approvalCovers,
  approvedRate,
  BuilderFeeSource,
  isBuilderSelectorRejection,
  UNTAGGED,
  DEFAULT_BUILDER_STATUS_URL,
  type BuilderSessionState,
} from './builder.js';
import { maskAddress } from './redact.js';

export const CANDLE_INTERVALS = Object.values(PerpsKlineInterval) as string[];

/**
 * A signer that can state who the account is and refuses to sign anything.
 *
 * The stored CLOB credentials mean `createSecureClient` authenticates without a
 * typed-data signature, and Perps orders are signed by the delegated session
 * key inside `PerpsSession` — so no wallet signature is needed at run time. If
 * the SDK ever asks for one anyway, this throws loudly instead of the server
 * quietly holding a key that could move funds.
 */
export function sealedSigner(address: string): Signer {
  const refuse = (what: string) => {
    throw new ToolError(
      'session_unavailable',
      `This server holds no wallet key, so it cannot ${what}. It trades only with the delegated Perps session key. `
        + 'If an operation genuinely needs the account wallet, do it in the PerpsX web app.',
    );
  };
  return {
    getAddress: async () => address as never,
    signTypedData: async () => refuse('sign typed data'),
    signMessage: async () => refuse('sign a message'),
    sendTransaction: async () => refuse('send a transaction'),
  } as Signer;
}

const MARKETS_CACHE_MS = 5_000;
const PORTFOLIO_CACHE_MS = 2_000;
const DAILY_PNL_CACHE_MS = 10_000;
const FILLS_PAGE_CAP = 20;

export class Venue {
  private publicClient: ReturnType<typeof createPublicClient> | null = null;
  private secureClient: SecureClient | null = null;
  private session: PerpsSession | null = null;
  private sessionPromise: Promise<PerpsSession> | null = null;
  private credentials: StoredCredentials | null = null;
  private builderFees = new BuilderFeeSource();
  private builder: BuilderSessionState = UNTAGGED;

  private marketsCache: { at: number; value: Market[] } | null = null;
  private portfolioCache: { at: number; value: PerpsPortfolio } | null = null;
  private dailyPnlCache: { at: number; value: DailyPnl } | null = null;

  /** Reloaded from disk each time so a re-authorise is picked up without a restart. */
  private creds(): StoredCredentials {
    const fresh = loadCredentials();
    if (this.credentials && this.credentials.perps.proxy !== fresh.perps.proxy) {
      // A different session key: drop the client bound to the old one.
      void this.closeSession();
    }
    this.credentials = fresh;
    return fresh;
  }

  credentialsSummarySource(): StoredCredentials {
    return this.creds();
  }

  public(): ReturnType<typeof createPublicClient> {
    if (!this.publicClient) this.publicClient = createPublicClient();
    return this.publicClient;
  }

  /**
   * The authenticated session, resumed from the stored delegated key.
   *
   * Expiry is checked before anything is attempted, and `openPerpsSession` is
   * only ever called with `credentials` — never with `expiresIn`, which is what
   * would mint a new 7-day key. An expired session is a dead end here by
   * construction, not by convention.
   */
  async authed(): Promise<PerpsSession> {
    const credentials = this.creds();
    assertSessionLive(credentials);
    if (this.session && !this.session.closed) return this.session;
    if (this.sessionPromise) return this.sessionPromise;

    this.sessionPromise = (async () => {
      try {
        if (!this.secureClient) {
          this.secureClient = await createSecureClient({
            signer: sealedSigner(credentials.account.signer),
            wallet: credentials.account.wallet,
            credentials: clobCredsOf(credentials),
          });
        }
        const resolved = String(this.secureClient.account.wallet).toLowerCase();
        if (resolved !== credentials.account.wallet.toLowerCase()) {
          throw new ToolError(
            'session_unavailable',
            `Polymarket resolved account ${maskAddress(resolved)}, not the authorised ${maskAddress(credentials.account.wallet)}. `
              + 'Re-authorise before trading.',
          );
        }
        const session = await this.openAttributedSession(credentials, resolved);
        this.session = session;
        return session;
      } catch (error) {
        this.secureClient = null;
        this.session = null;
        if (error instanceof ToolError) throw error;
        const message = error instanceof Error ? error.message : String(error);
        if (/expire|unauthor|forbidden|invalid.*(session|credential)|revok/i.test(message)) {
          // The venue, not the clock, says the key is no longer good. Same dead
          // end: say so, do not try to open a new one.
          throw new SessionExpiredError(credentials.perps.expiresAt);
        }
        throw toToolError(error, 'session_unavailable');
      } finally {
        this.sessionPromise = null;
      }
    })();
    return this.sessionPromise;
  }

  async closeSession(): Promise<void> {
    const session = this.session;
    this.session = null;
    this.secureClient = null;
    this.builder = UNTAGGED;
    this.portfolioCache = null;
    this.dailyPnlCache = null;
    if (session && !session.closed) await session.close().catch(() => {});
  }

  /**
   * The builder-status source, rebuilt when the configured URL changes.
   *
   * A missing or invalid risk config must not break read-only tools, so the
   * default endpoint stands in; the write path enforces the config separately.
   */
  private fees(): BuilderFeeSource {
    let url = DEFAULT_BUILDER_STATUS_URL;
    try {
      url = loadConfig().builderStatusUrl;
    } catch {
      // Leave the default; loadConfig's own error surfaces on the write path.
    }
    if (this.builderFees.statusUrl() !== url) this.builderFees = new BuilderFeeSource(url);
    return this.builderFees;
  }

  /**
   * Opens the session with PerpsX builder attribution when the fee is on.
   *
   * Mirrors `openTaggedSession` in apps/web/src/lib/polymarket/builder-fee.ts:
   * attribution is attached when the fee is active and the trader is not the
   * builder account; a venue rejection of the builder selector may fall back to
   * an untagged session only when attribution is optional. Required mode
   * surfaces the failure rather than silently opening an untagged session.
   *
   * Stored credentials carry no attribution, so a RESUMED session needs the tag
   * just as a new one does (`ResumePerpsSessionRequest.builderAttribution`).
   */
  private async openAttributedSession(credentials: StoredCredentials, resolvedWallet: string): Promise<PerpsSession> {
    const client = this.secureClient;
    if (!client) throw new ToolError('session_unavailable', 'Perps client unavailable.');
    const request = { credentials: perpsCredsOf(credentials) };
    const status = await this.fees().read();

    // Polymarket requires the builder and trader to be different accounts. The
    // operator's own wallet is a legitimate trader here; it simply cannot be
    // asked to attribute to itself.
    const self = status.settings != null
      && resolvedWallet.toLowerCase() === status.settings.builderAddress.toLowerCase();

    if (!status.settings || self) {
      const session = await client.openPerpsSession(request);
      this.builder = { ...status, selfBuilderAccount: self, sessionTaggedBuilder: null, approved: null, approvedRate: null };
      return session;
    }

    let session: PerpsSession;
    try {
      session = await client.openPerpsSession({ ...request, builderAttribution: status.settings.builderAddress });
    } catch (error) {
      if (!isBuilderSelectorRejection(error) || status.settings.required) throw error;
      session = await client.openPerpsSession(request);
    }

    // A requested builder selector is intent, not evidence. The SDK resolves
    // effective terms from the saved grant; only those terms prove that orders
    // signed by this session will carry PerpsX attribution.
    const attribution = session.builderAttribution;
    const tagged = attribution?.builderAddress.toLowerCase() === status.settings.builderAddress.toLowerCase()
      && Number(attribution.feeRate) > 0
      && Number(attribution.feeRate) === Number(status.settings.feeRate)
      ? status.settings.builderAddress.toLowerCase()
      : null;

    this.builder = {
      ...status,
      selfBuilderAccount: false,
      sessionTaggedBuilder: tagged,
      ...(await this.readApproval(session, status.settings.builderAddress, status.settings.feeRate)),
    };
    return session;
  }

  /** The trader's standing grant. A failure leaves it unknown, never "approved". */
  private async readApproval(
    session: PerpsSession,
    builder: string,
    feeRate: string,
  ): Promise<{ approved: boolean | null; approvedRate: number | null }> {
    try {
      const approvals = await session.fetchBuilderApprovals({ builder });
      return { approved: approvalCovers(approvals, builder, feeRate), approvedRate: approvedRate(approvals, builder) };
    } catch {
      return { approved: null, approvedRate: null };
    }
  }

  /**
   * The leverage this account currently has configured for an instrument.
   *
   * Used as the default when an order omits `leverage`, so an agent never has
   * to guess one and never silently raises it. Returns null when the venue does
   * not answer; the caller then falls back to the most conservative value
   * rather than assuming.
   */
  async currentLeverage(instrumentId: number): Promise<{ leverage: number; crossMargin: boolean } | null> {
    try {
      const session = await this.authed();
      const configs = await session.fetchAccountConfig({ instrumentId });
      const config = configs.find((entry) => entry.instrumentId === instrumentId) ?? configs[0];
      if (!config || !(Number(config.leverage) > 0)) return null;
      return { leverage: Number(config.leverage), crossMargin: config.cross === true };
    } catch {
      return null;
    }
  }

  /** The attribution state of the open session, for session_status and the preview. */
  builderState(): BuilderSessionState {
    return this.builder;
  }

  /**
   * Re-reads the policy and, when the open session is untagged but attribution
   * is now available, reopens it tagged — the recovery
   * `ensureBuilderAttributedSession` performs in the browser for a session that
   * started during a transient status outage.
   */
  async refreshBuilderPolicy(opts: { force?: boolean } = {}): Promise<BuilderSessionState> {
    await this.authed();
    // The 30s cache governs by default, as it does in the browser: a policy
    // read per order preview would add a network round trip to every order.
    const status = await this.fees().read(opts);
    const current = this.builder;
    this.builder = { ...current, ...status };

    if (!status.settings || current.selfBuilderAccount) return this.builder;
    const wanted = status.settings.builderAddress.toLowerCase();
    if (current.sessionTaggedBuilder === wanted
      && Number(current.settings?.feeRate) === Number(status.settings.feeRate)) {
      if (this.session && (opts.force || this.builder.approved == null)) {
        this.builder = {
          ...this.builder,
          ...(await this.readApproval(this.session, status.settings.builderAddress, status.settings.feeRate)),
        };
      }
      return this.builder;
    }

    // Untagged against an active policy: reopen so the tag is applied.
    await this.closeSession();
    await this.authed();
    return this.builder;
  }

  // ---------- public market data ----------

  async markets(force = false): Promise<Market[]> {
    if (!force && this.marketsCache && Date.now() - this.marketsCache.at < MARKETS_CACHE_MS) {
      return this.marketsCache.value;
    }
    const client = this.public();
    const [instruments, tickers] = await Promise.all([
      client.fetchPerpsInstruments(),
      client.fetchPerpsTickers(),
    ]);
    const tickerById = new Map(tickers.map((ticker) => [ticker.instrumentId, ticker]));
    const value = instruments.map((instrument) => instrumentToMarket(instrument, tickerById.get(instrument.id)));
    this.marketsCache = { at: Date.now(), value };
    return value;
  }

  async market(idOrSymbol: string): Promise<Market> {
    const markets = await this.markets();
    const resolved = resolveMarketFromRoute(markets, idOrSymbol);
    if (!resolved) {
      throw new ToolError(
        'validation',
        `No Polymarket Perps market matches "${idOrSymbol}". Call list_markets for the current symbols.`,
      );
    }
    return resolved;
  }

  instrumentIdOf(market: Market): number {
    if (market.instrumentId == null) {
      throw new ToolError('validation', `${market.symbol} has no instrument id on this venue, so it cannot be traded here.`);
    }
    return market.instrumentId;
  }

  async book(market: Market, depth: 10 | 100 | 500 | 1000 = 10): Promise<OrderBook> {
    const raw = await this.public().fetchPerpsBook({ instrumentId: this.instrumentIdOf(market), depth });
    return perpsBookToOrderBook(market.id, raw);
  }

  /** Best-effort book for pricing. Null (never a made-up level) when unavailable. */
  async bookOrNull(market: Market): Promise<PerpsBook | null> {
    try {
      return await this.public().fetchPerpsBook({ instrumentId: this.instrumentIdOf(market), depth: 10 });
    } catch {
      return null;
    }
  }

  async candles(market: Market, interval: string, limit: number): Promise<Candle[]> {
    const known = CANDLE_INTERVALS.includes(interval);
    if (!known) {
      throw new ToolError('validation', `Unknown candle interval "${interval}". Supported: ${CANDLE_INTERVALS.join(', ')}.`);
    }
    const out: Candle[] = [];
    const pages = this.public().listPerpsCandles({
      instrumentId: this.instrumentIdOf(market),
      interval: interval as PerpsKlineInterval,
    });
    for await (const page of pages) {
      for (const candle of page.items) out.push(perpsCandleToCandle(candle));
      if (out.length >= limit || !page.hasMore) break;
    }
    return out.slice(-limit);
  }

  async fundingHistory(market: Market, sinceMs: number, limit: number): Promise<Array<{ time: string; rate: number }>> {
    const out: Array<{ time: string; rate: number }> = [];
    const pages = this.public().listPerpsFundingHistory({
      instrumentId: this.instrumentIdOf(market),
      start: sinceMs,
    });
    for await (const page of pages) {
      for (const entry of page.items) {
        out.push({
          time: new Date(Number(entry.timestamp)).toISOString(),
          rate: Number.parseFloat(String(entry.fundingRate)),
        });
      }
      if (out.length >= limit || !page.hasMore) break;
    }
    return out.slice(-limit);
  }

  // ---------- account ----------

  async portfolio(force = false): Promise<PerpsPortfolio> {
    if (!force && this.portfolioCache && Date.now() - this.portfolioCache.at < PORTFOLIO_CACHE_MS) {
      return this.portfolioCache.value;
    }
    const session = await this.authed();
    const value = await session.fetchPortfolio();
    this.portfolioCache = { at: Date.now(), value };
    return value;
  }

  async wallet(force = false): Promise<Wallet> {
    return portfolioToWallet(await this.portfolio(force));
  }

  async positions(force = false): Promise<Position[]> {
    const [portfolio, markets] = await Promise.all([this.portfolio(force), this.markets()]);
    return portfolioToPositions(portfolio, markets);
  }

  async openOrders(market?: Market): Promise<Order[]> {
    const session = await this.authed();
    const markets = await this.markets();
    const raw = await session.fetchOpenOrders(market ? { instrumentId: this.instrumentIdOf(market) } : undefined);
    return raw.map((order) => this.mapOrder(order, markets));
  }

  async ordersByClientOrderId(clientOrderId: string): Promise<Order[]> {
    const session = await this.authed();
    const markets = await this.markets();
    const raw = await session.fetchOrders({ clientOrderId });
    return raw.filter((order) => order.clientOrderId === clientOrderId).map((order) => this.mapOrder(order, markets));
  }

  mapOrder(order: PerpsOrder, markets: Market[]): Order {
    const market = markets.find((candidate) => candidate.instrumentId === order.instrumentId);
    return perpsOrderToOrder(order, market?.id ?? String(order.instrumentId));
  }

  async fills(args: { market?: Market; sinceMs?: number; limit: number }): Promise<Fill[]> {
    const session = await this.authed();
    const markets = await this.markets();
    const out: Fill[] = [];
    let pages = 0;
    const request = {
      ...(args.market ? { instrumentId: this.instrumentIdOf(args.market) } : {}),
      ...(args.sinceMs ? { start: args.sinceMs } : {}),
    };
    for await (const page of session.listFills(request)) {
      for (const fill of page.items) {
        const market = markets.find((candidate) => candidate.instrumentId === fill.instrumentId);
        out.push(perpsFillToFill(fill, market?.id ?? String(fill.instrumentId)));
      }
      pages += 1;
      if (out.length >= args.limit || !page.hasMore || pages >= FILLS_PAGE_CAP) break;
    }
    return out.slice(0, args.limit);
  }

  async fundingPayments(args: { sinceMs: number; limit: number }): Promise<FundingPayment[]> {
    const session = await this.authed();
    const markets = await this.markets();
    const out: FundingPayment[] = [];
    let pages = 0;
    for await (const page of session.listFundingPayments({ start: args.sinceMs })) {
      for (const payment of page.items) {
        const market = markets.find((candidate) => candidate.instrumentId === payment.instrumentId);
        out.push(perpsFundingPaymentToFundingPayment(payment, market?.id ?? String(payment.instrumentId)));
      }
      pages += 1;
      if (out.length >= args.limit || !page.hasMore || pages >= FILLS_PAGE_CAP) break;
    }
    return out.slice(0, args.limit);
  }

  /**
   * Today's realised result, for the daily loss limit.
   *
   * Realised PnL on closing fills, less fees actually charged, plus funding
   * (negative when paid). Unrealised PnL is deliberately excluded: the limit is
   * about losses the account has taken, not marks that may come back.
   */
  async dailyPnl(force = false): Promise<DailyPnl> {
    if (!force && this.dailyPnlCache && Date.now() - this.dailyPnlCache.at < DAILY_PNL_CACHE_MS) {
      return this.dailyPnlCache.value;
    }
    const since = startOfUtcDay();
    const [fills, funding] = await Promise.all([
      this.fills({ sinceMs: since, limit: 1000 }),
      this.fundingPayments({ sinceMs: since, limit: 1000 }),
    ]);
    const realizedUsd = fills.reduce((total, fill) => total + (fill.pnl ?? 0), 0);
    const feesUsd = fills.reduce((total, fill) => total + (fill.totalFee ?? fill.fee ?? 0), 0);
    const fundingUsd = funding.reduce((total, payment) => total + payment.amount, 0);
    const parts = { realizedUsd, feesUsd, fundingUsd };
    const value: DailyPnl = {
      since: new Date(since).toISOString(),
      ...parts,
      netUsd: dailyNet(parts),
    };
    this.dailyPnlCache = { at: Date.now(), value };
    return value;
  }

  /** Call after any write: cached account reads must not outlive a trade. */
  invalidateAccount(): void {
    this.portfolioCache = null;
    this.dailyPnlCache = null;
  }
}

export function startOfUtcDay(now = Date.now()): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
