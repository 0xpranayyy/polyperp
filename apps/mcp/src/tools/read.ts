/**
 * Read tools. Market data and account state, straight from Polymarket.
 *
 * None of these can place or cancel anything. The account reads need a live
 * trading session, so they are the first place an expired session shows up —
 * and they say so plainly rather than returning empty data that would read as
 * "no positions".
 */
import { builderFeeOrderGate, effectiveBuilderFeeRate, formatFeeRate } from '../builder.js';
import { maskAddress } from '../redact.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Market } from '@polyperp/shared';
import { CANDLE_INTERVALS, startOfUtcDay } from '../venue.js';
import { loadConfig } from '../config.js';
import { readHalt } from '../halt.js';
import { summarize } from '../credentials.js';
import { openNotionalUsd } from '../risk.js';
import { readTool } from '../respond.js';
import { ToolError } from '../errors.js';
import type { ServerContext } from '../context.js';

const marketArg = z.string().min(1).describe('Market symbol or id, e.g. "BTC-USD".');

/** The compact row used by list_markets; get_market returns the whole record. */
function marketRow(market: Market) {
  return {
    symbol: market.symbol,
    id: market.id,
    name: market.name,
    assetClass: market.assetClass,
    markPrice: market.markPrice,
    indexPrice: market.indexPrice,
    change24hPct: market.change24h,
    volume24h: market.volume24hAvailable === false ? null : market.volume24h,
    openInterest: market.openInterest,
    fundingRate: market.fundingRate,
    maxLeverage: market.maxLeverage,
    tickSize: market.tickSize,
    minNotional: market.minNotional ?? null,
    closeOnly: market.closeOnly ?? false,
    settled: market.settled ?? false,
  };
}

export function registerReadTools(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    'list_markets',
    {
      title: 'List Perps markets',
      description:
        'Live Polymarket Perps markets with mark price, 24h change, funding rate, open interest and max leverage. '
        + 'volume24h is null when the venue omits it — that is not zero volume. '
        + 'Returns 25 rows by default; pass search to find one market, or raise limit to page further. '
        + 'count is the number that matched, returned is the number in this response.',
      inputSchema: {
        search: z.string().min(1).optional().describe('Case-insensitive filter on symbol or name.'),
        assetClass: z.enum(['crypto', 'equity', 'index', 'commodity', 'other']).optional(),
        // Deliberately small: the venue lists ~100 markets, and returning all of
        // them costs an agent roughly 12k tokens of context per call. Callers
        // that want the whole list can still ask for it.
        limit: z.number().int().min(1).max(500).default(25),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async ({ search, assetClass, limit }) => {
      let markets = await ctx.venue.markets();
      if (assetClass) markets = markets.filter((market) => market.assetClass === assetClass);
      if (search) {
        const needle = search.toLowerCase();
        markets = markets.filter(
          (market) => market.symbol.toLowerCase().includes(needle) || market.name.toLowerCase().includes(needle),
        );
      }
      const page = markets.slice(0, limit);
      return {
        count: markets.length,
        returned: page.length,
        truncated: page.length < markets.length,
        markets: page.map(marketRow),
        asOf: new Date().toISOString(),
      };
    }),
  );

  server.registerTool(
    'get_market',
    {
      title: 'Get one Perps market',
      description:
        'Full instrument detail for one market: prices, funding, leverage tiers, notional caps, decimals, '
        + 'min notional and delisting state. Use this before sizing an order.',
      inputSchema: { market: marketArg },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async ({ market }) => {
      const resolved = await ctx.venue.market(market);
      return { market: resolved, asOf: new Date().toISOString() };
    }),
  );

  server.registerTool(
    'get_order_book',
    {
      title: 'Get order book',
      description: 'Current bids and asks for one market, as reported by the venue.',
      inputSchema: {
        market: marketArg,
        depth: z.union([z.literal(10), z.literal(100), z.literal(500), z.literal(1000)]).default(10),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async ({ market, depth }) => {
      const resolved = await ctx.venue.market(market);
      const book = await ctx.venue.book(resolved, depth);
      return {
        market: resolved.symbol,
        bestBid: book.bids[0]?.price ?? null,
        bestAsk: book.asks[0]?.price ?? null,
        bids: book.bids,
        asks: book.asks,
        timestamp: book.timestamp,
      };
    }),
  );

  server.registerTool(
    'get_candles',
    {
      title: 'Get candles',
      description: `OHLCV candles for one market. Intervals: ${CANDLE_INTERVALS.join(', ')}.`,
      inputSchema: {
        market: marketArg,
        interval: z.string().default('1h').describe(`One of: ${CANDLE_INTERVALS.join(', ')}`),
        limit: z.number().int().min(1).max(1000).default(200),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async ({ market, interval, limit }) => {
      const resolved = await ctx.venue.market(market);
      const candles = await ctx.venue.candles(resolved, interval, limit);
      return { market: resolved.symbol, interval, count: candles.length, candles };
    }),
  );

  server.registerTool(
    'get_positions',
    {
      title: 'Get open positions',
      description:
        'Open positions on the authorised Polymarket Perps account, with entry, mark, leverage, margin, '
        + 'liquidation price and unrealised PnL as the venue reports them.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async () => {
      const positions = await ctx.venue.positions(true);
      return {
        count: positions.length,
        openNotionalUsd: openNotionalUsd(positions),
        positions,
        asOf: new Date().toISOString(),
      };
    }),
  );

  server.registerTool(
    'get_open_orders',
    {
      title: 'Get open orders',
      description: 'Resting orders on the account, optionally for one market. Includes each order\'s clientOrderId.',
      inputSchema: { market: marketArg.optional(), clientOrderId: z.string().min(1).optional() },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async ({ market, clientOrderId }) => {
      if (clientOrderId) {
        const orders = await ctx.venue.ordersByClientOrderId(clientOrderId);
        return { lookup: 'clientOrderId', clientOrderId, count: orders.length, orders };
      }
      const resolved = market ? await ctx.venue.market(market) : undefined;
      const orders = await ctx.venue.openOrders(resolved);
      return { count: orders.length, orders, asOf: new Date().toISOString() };
    }),
  );

  server.registerTool(
    'get_fills',
    {
      title: 'Get fills',
      description:
        'Executed fills on the account, newest first, with price, size, fees, realised PnL and whether the fill '
        + 'came from a liquidation or settlement.',
      inputSchema: {
        market: marketArg.optional(),
        sinceHours: z.number().min(0.1).max(24 * 90).optional().describe('Only fills from the last N hours.'),
        limit: z.number().int().min(1).max(500).default(50),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async ({ market, sinceHours, limit }) => {
      const resolved = market ? await ctx.venue.market(market) : undefined;
      const fills = await ctx.venue.fills({
        ...(resolved ? { market: resolved } : {}),
        ...(sinceHours ? { sinceMs: Date.now() - sinceHours * 3_600_000 } : {}),
        limit,
      });
      return { count: fills.length, fills };
    }),
  );

  server.registerTool(
    'get_balance',
    {
      title: 'Get account balance',
      description:
        'Collateral and margin on the authorised account. availableBalance is the budget for new order margin '
        + '(equity minus reserved initial margin); withdrawable is lower because it also subtracts the venue\'s '
        + '10%-of-notional withdrawal floor.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async () => {
      const wallet = await ctx.venue.wallet(true);
      return { balance: wallet, asOf: new Date().toISOString() };
    }),
  );

  server.registerTool(
    'get_funding_history',
    {
      title: 'Get funding history',
      description:
        'Funding history. scope="market" returns the venue\'s published funding rates for one market (no account '
        + 'needed). scope="account" returns funding actually charged to or paid to this account; a negative amount '
        + 'means the account paid.',
      inputSchema: {
        scope: z.enum(['market', 'account']).default('account'),
        market: marketArg.optional().describe('Required when scope="market".'),
        sinceHours: z.number().min(1).max(24 * 90).default(24 * 7),
        // Deliberately small: the venue lists ~100 markets, and returning all of
        // them costs an agent roughly 12k tokens of context per call. Callers
        // that want the whole list can still ask for it.
        limit: z.number().int().min(1).max(500).default(25),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async ({ scope, market, sinceHours, limit }) => {
      const sinceMs = Date.now() - sinceHours * 3_600_000;
      if (scope === 'market') {
        if (!market) throw new ToolError('validation', 'scope="market" needs a market symbol or id.');
        const resolved = await ctx.venue.market(market);
        const rates = await ctx.venue.fundingHistory(resolved, sinceMs, limit);
        return {
          scope,
          market: resolved.symbol,
          fundingIntervalHours: resolved.fundingIntervalHours ?? 1,
          count: rates.length,
          rates,
        };
      }
      const payments = await ctx.venue.fundingPayments({ sinceMs, limit });
      const netUsd = payments.reduce((total, payment) => total + payment.amount, 0);
      return { scope, since: new Date(sinceMs).toISOString(), count: payments.length, netUsd, payments };
    }),
  );

  server.registerTool(
    'session_status',
    {
      title: 'Session, limits and in-flight orders',
      description:
        'Whether this server can trade right now: session expiry, the risk limits it enforces, the halt flag, '
        + 'today\'s realised result against the daily loss limit, and any order it signed whose outcome is still '
        + 'unresolved. Check this after a restart, or after an unconfirmed order, before placing anything.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    readTool(async () => {
      // This is the tool an agent reaches for when something is wrong, so it
      // reports a missing or broken credential as data rather than failing. Every
      // other account tool still refuses.
      let session: ReturnType<typeof summarize> | null = null;
      let sessionError: string | null = null;
      try {
        session = summarize(ctx.venue.credentialsSummarySource());
      } catch (error) {
        sessionError = (error as Error).message;
      }
      const halt = readHalt();
      let limits: unknown;
      let limitsError: string | null = null;
      try {
        limits = loadConfig();
      } catch (error) {
        limits = null;
        limitsError = (error as Error).message;
      }
      const unresolved = ctx.orders.unresolved();

      // Builder attribution is the one gate an agent cannot infer from its own
      // limits, so it is reported here as data: the gate verdict, plus the fee
      // this account would actually pay on a new fill.
      let attribution: Record<string, unknown> | null = null;
      if (session && !session.expired) {
        try {
          const builder = await ctx.venue.refreshBuilderPolicy();
          const gate = builderFeeOrderGate(builder, false);
          attribution = {
            newOrdersAllowed: gate === 'allow',
            gate,
            required: builder.required,
            builder: builder.settings ? maskAddress(builder.settings.builderAddress) : null,
            feeRate: builder.settings?.feeRate ?? null,
            feeRatePct: builder.settings ? formatFeeRate(builder.settings.feeRate) : null,
            sessionAttributed: builder.sessionTaggedBuilder != null,
            approved: builder.approved,
            effectiveFeeRate: effectiveBuilderFeeRate(builder.settings, builder.approved, builder.approvedRate),
            tradingAsBuilderAccount: builder.selfBuilderAccount,
            policyOffReason: builder.reason,
            note: gate === 'allow'
              ? null
              : 'Reduce-only orders bypass new-exposure limits but still require a PerpsX builder-tagged session.',
          };
        } catch (error) {
          attribution = { newOrdersAllowed: false, gate: 'unknown', error: (error as Error).message };
        }
      }

      let today: unknown = null;
      let todayError: string | null = null;
      if (session && !session.expired) {
        try {
          today = await ctx.venue.dailyPnl(true);
        } catch (error) {
          todayError = `Today's realised result could not be read: ${(error as Error).message}`;
        }
      }
      return {
        canTrade: session != null && !session.expired && !halt.halted && limitsError == null
          && attribution?.newOrdersAllowed === true,
        builderAttribution: attribution,
        account: session
          ? { signer: session.signer, wallet: session.wallet, walletType: session.walletType }
          : null,
        session: session
          ? {
              authorized: true,
              label: session.label,
              expiresAt: session.sessionExpiresAt,
              expired: session.expired,
              expiringSoon: session.expiringSoon,
              reauthorizeWith: 'npm run authorize -w @polyperp/mcp',
            }
          : {
              authorized: false,
              error: sessionError,
              reauthorizeWith: 'npm run authorize -w @polyperp/mcp',
            },
        halt,
        limits,
        limitsError,
        today,
        todayError,
        sinceUtcDayStart: new Date(startOfUtcDay()).toISOString(),
        unresolvedOrders: unresolved,
        outstandingPreviews: ctx.previews.size(),
      };
    }),
  );
}
