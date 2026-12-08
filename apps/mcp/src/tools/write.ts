/**
 * Write tools. These sign and send real orders against real money.
 *
 * Shape of every one of them: load the risk config and the halt flag from disk,
 * refuse on the server's own terms with the numbers in the message, log the
 * attempt, act, log the outcome. `place_order` additionally cannot act at all
 * on its first call — it returns a preview and a short-lived token, and only a
 * second call carrying that token submits.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { MarginMode, OrderType, PlaceOrderRequest, TimeInForce } from '@polyperp/shared';
import { assertPerpsCancelAccepted } from '@/lib/polymarket/cancel-result';
import { closeQuantity } from '@/lib/trading-tools';
import { loadConfig } from '../config.js';
import { readHalt, setHalt } from '../halt.js';
import { ToolError, toToolError } from '../errors.js';
import { assertMarketAllowed, assertNotHalted } from '../risk.js';
import { preflight, submit } from '../order-engine.js';
import { ensureLeverage } from '../leverage.js';
import { writeTool } from '../respond.js';
import type { ServerContext } from '../context.js';

const marketArg = z.string().min(1).describe('Market symbol or id, e.g. "BTC-USD".');

export function registerWriteTools(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    'place_order',
    {
      title: 'Place an order (two-step)',
      description:
        'Place a REAL order on Polymarket Perps with real money. Two steps, always.\n\n'
        + '1. Call without confirmationToken. Nothing is signed. You get back the quantized size, notional, '
        + 'initial margin, leverage, estimated liquidation price and fee estimate, plus a confirmationToken.\n'
        + '2. Call again with ONLY that token — place_order({confirmationToken}) — to submit exactly what was '
        + 'previewed. You may instead resend the original parameters alongside the token; they must match.\n\n'
        + 'Size: give either size (base units of the instrument, e.g. 0.01 BTC) or sizeUsd (notional in dollars), '
        + 'not both. sizeUsd is converted at the same reference price the preview reports.\n\n'
        + 'The token is single-use and does not survive a restart of this server. If it expires before you confirm, '
        + 'this returns a FRESH preview with a new token and new numbers rather than an error — the market moved, so '
        + 'read it again before confirming. Every limit (per-order notional, leverage, total open notional, daily '
        + 'loss, allowed markets) is re-checked on the second call and refuses with the configured number next to '
        + 'the actual one. An identical order already in flight is refused rather than sent twice. If the venue '
        + 'answer cannot be read, the result says "unconfirmed" — the order may be live, so check get_open_orders '
        + 'and get_fills for its clientOrderId and never resubmit.',
      inputSchema: {
        market: marketArg.optional().describe('Required for a preview. Omit when confirming with a token alone.'),
        side: z.enum(['buy', 'sell']).optional().describe('Required for a preview. Omit when confirming with a token alone.'),
        type: z.enum(['market', 'limit']).optional(),
        size: z.number().positive().optional()
          .describe('Size in BASE UNITS of the instrument (0.01 = 0.01 BTC), not dollars. Give this or sizeUsd.'),
        sizeUsd: z.number().positive().optional()
          .describe('Size as notional in US dollars, converted at the price the preview reports. Give this or size.'),
        price: z.number().positive().optional().describe('Limit price. Required in practice for type="limit".'),
        leverage: z.number().positive().optional()
          .describe('Account leverage for this instrument. Defaults to the leverage this account already has set for it, or 1x when that cannot be read.'),
        marginMode: z.enum(['isolated', 'cross']).optional(),
        timeInForce: z.enum(['GTC', 'IOC', 'FOK']).optional(),
        postOnly: z.boolean().optional().describe('GTC limit orders only: reject rather than cross the book.'),
        reduceOnly: z.boolean().optional().describe('Only ever reduces the position. Exempt from the halt flag, the daily loss limit and the open-notional cap.'),
        takeProfitPrice: z.number().positive().optional(),
        stopLossPrice: z.number().positive().optional(),
        maxSlippagePct: z.number().positive().max(50).optional().describe('Market orders: sent as an IOC limit at the worst acceptable price.'),
        confirmationToken: z.string().min(1).optional().describe('Omit for a preview. Pass it alone to submit exactly what was previewed.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    writeTool('place_order', async (args) => {
      const config = loadConfig();

      // Confirming with the token alone: the order submitted is the one the
      // preview was built from, read back from the record rather than rebuilt
      // from arguments. This is why a mismatch cannot slip through.
      const replay = args.confirmationToken != null && args.market == null
        ? ctx.previews.peek(args.confirmationToken)
        : null;
      if (replay && replay.payload.tool !== 'place_order') {
        throw new ToolError(
          'preview_mismatch',
          'That token was issued by close_position. Confirm it there, or request a new place_order preview.',
        );
      }

      let order: PlaceOrderRequest;
      let sizeUsd: number | undefined;

      if (replay) {
        order = replay.payload.order;
      } else {
        if (args.market == null || args.side == null) {
          throw new ToolError(
            'validation',
            'market and side are required to price an order. To submit one already previewed, pass only its confirmationToken.',
          );
        }
        if ((args.size == null) === (args.sizeUsd == null)) {
          throw new ToolError(
            'validation',
            args.size == null
              ? 'Give a size: either size (base units of the instrument, e.g. 0.01 for 0.01 BTC) or sizeUsd (notional in dollars).'
              : 'Give size OR sizeUsd, not both — they are two ways of saying the same thing and could disagree.',
          );
        }
        const type = (args.type ?? 'limit') as OrderType;
        if (type === 'limit' && args.price == null) {
          throw new ToolError('validation', 'A limit order needs a price. Pass price, or use type="market".');
        }

        // An omitted leverage means "whatever this account already uses here",
        // never a guess, and never an increase. 1x if the venue will not say.
        const requestedMarket: string = args.market;
        const market = await ctx.venue.market(requestedMarket);
        const existing = args.leverage == null && market.instrumentId != null
          ? await ctx.venue.currentLeverage(market.instrumentId)
          : null;
        const leverage = args.leverage ?? existing?.leverage ?? 1;
        const marginMode = (args.marginMode
          ?? (existing ? (existing.crossMargin ? 'cross' : 'isolated') : 'isolated')) as MarginMode;

        sizeUsd = args.sizeUsd;
        order = {
          marketId: requestedMarket,
          side: args.side,
          type,
          // Replaced inside preflight when sizeUsd is given, at the reference
          // price the preview reports.
          size: args.size ?? 1,
          leverage,
          marginMode,
          ...(args.price != null ? { price: args.price } : {}),
          ...(args.timeInForce ? { timeInForce: args.timeInForce as TimeInForce } : {}),
          ...(args.postOnly != null ? { postOnly: args.postOnly } : {}),
          ...(args.reduceOnly != null ? { reduceOnly: args.reduceOnly } : {}),
          ...(args.takeProfitPrice != null ? { takeProfitPrice: args.takeProfitPrice } : {}),
          ...(args.stopLossPrice != null ? { stopLossPrice: args.stopLossPrice } : {}),
          ...(args.maxSlippagePct != null ? { maxSlippagePct: args.maxSlippagePct } : {}),
        };
      }

      const pre = await preflight(ctx, config, order, sizeUsd != null ? { sizeUsd } : {});

      const asPreview = (note: string, extra: Record<string, unknown> = {}) => {
        const preview = ctx.previews.create({
          fingerprint: pre.fingerprint,
          clientOrderId: '',
          payload: { preview: pre.preview, order: pre.order, tool: 'place_order' },
          ttlMs: config.previewTtlMs,
        });
        return {
          value: {
            stage: 'preview',
            submitted: false,
            note,
            preview: pre.preview,
            confirmationToken: preview.token,
            tokenExpiresAt: new Date(preview.expiresAt).toISOString(),
            tokenTtlMs: config.previewTtlMs,
            limits: config,
            ...extra,
          },
          detail: `preview ${pre.market.symbol} ${pre.order.side} ${pre.preview.size} @ ${pre.preview.referencePrice}`,
        };
      };

      if (!args.confirmationToken) {
        return asPreview(
          'Nothing has been sent. To submit exactly this, call place_order again with only confirmationToken.',
        );
      }

      if (!replay) {
        // Parameters were resent alongside the token: they must describe the
        // same order the token was issued for.
        try {
          ctx.previews.peek(args.confirmationToken);
        } catch (error) {
          if (error instanceof ToolError && error.code === 'preview_expired') {
            return asPreview(
              'That preview expired before it was confirmed, so NOTHING WAS SENT and this is a fresh one priced just '
                + 'now. Check the numbers — the market may have moved — then confirm with the new confirmationToken.',
              { previousPreviewExpired: true },
            );
          }
          throw error;
        }
      }

      try {
        ctx.previews.consume(args.confirmationToken, pre.fingerprint);
      } catch (error) {
        if (error instanceof ToolError && error.code === 'preview_expired') {
          return asPreview(
            'That preview expired before it was confirmed, so NOTHING WAS SENT and this is a fresh one priced just '
              + 'now. Check the numbers — the market may have moved — then confirm with the new confirmationToken.',
            { previousPreviewExpired: true },
          );
        }
        throw error;
      }
      const outcome = await submit(ctx, pre, config);
      return {
        value: {
          stage: 'submitted',
          submitted: true,
          clientOrderId: outcome.clientOrderId,
          venueStatus: outcome.venueStatus,
          message: outcome.message,
          leverageOutcome: outcome.leverage,
          order: outcome.order,
          previewAtSubmission: pre.preview,
        },
        clientOrderId: outcome.clientOrderId,
        detail: `${pre.market.symbol} ${order.side} ${pre.preview.size} -> ${outcome.venueStatus}`,
      };
    }),
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel one order',
      description:
        'Cancel a resting order by venue order id or by clientOrderId. Cancelling only reduces risk, so it works '
        + 'even while trading is halted. A rejection from the venue is reported as a failure, not a success.',
      inputSchema: {
        orderId: z.string().min(1).optional().describe('Venue order id, as get_open_orders reports it.'),
        clientOrderId: z.string().min(1).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    writeTool('cancel_order', async (args) => {
      if (!args.orderId && !args.clientOrderId) {
        throw new ToolError('validation', 'Pass orderId or clientOrderId.');
      }
      if (args.orderId && args.clientOrderId) {
        throw new ToolError('validation', 'Pass orderId or clientOrderId, not both.');
      }
      const session = await ctx.venue.authed();
      let request: Parameters<typeof session.cancelOrder>[0];
      if (args.orderId) {
        const numeric = Number(args.orderId);
        if (!Number.isInteger(numeric)) {
          throw new ToolError('validation', `orderId "${args.orderId}" is not a venue order id. Use get_open_orders, or pass clientOrderId.`);
        }
        request = { orderId: numeric } as Parameters<typeof session.cancelOrder>[0];
      } else {
        request = { clientOrderId: args.clientOrderId } as Parameters<typeof session.cancelOrder>[0];
      }
      try {
        const result = await session.cancelOrder(request);
        assertPerpsCancelAccepted(result);
      } catch (error) {
        throw toToolError(error, 'venue_rejected');
      }
      ctx.venue.invalidateAccount();
      const target = args.orderId ?? args.clientOrderId!;
      return {
        value: { cancelled: true, target, remainingOpenOrders: (await ctx.venue.openOrders()).length },
        detail: `cancelled ${target}`,
      };
    }),
  );

  server.registerTool(
    'cancel_all',
    {
      title: 'Cancel all orders',
      description:
        'Cancel every resting order, or every resting order in one market. Risk-reducing, so available while '
        + 'trading is halted. Does not close positions — use close_position for that.',
      inputSchema: { market: marketArg.optional().describe('Omit to cancel across all markets.') },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    writeTool('cancel_all', async (args) => {
      const session = await ctx.venue.authed();
      const market = args.market ? await ctx.venue.market(args.market) : undefined;
      const before = (await ctx.venue.openOrders(market)).length;
      try {
        if (market) await session.cancelAllOrders({ instrumentId: ctx.venue.instrumentIdOf(market) });
        else await session.cancelAllOrders();
      } catch (error) {
        throw toToolError(error, 'venue_rejected');
      }
      ctx.venue.invalidateAccount();
      return {
        value: {
          cancelled: true,
          scope: market ? market.symbol : 'all markets',
          openOrdersBefore: before,
          openOrdersAfter: (await ctx.venue.openOrders(market)).length,
        },
        detail: `cancel_all ${market ? market.symbol : 'all'} (${before} resting)`,
      };
    }),
  );

  server.registerTool(
    'close_position',
    {
      title: 'Close a position',
      description:
        'Close all or part of an open position with a reduce-only order. It requires a current PerpsX builder-tagged '
        + 'session, but does not require a separate fee approval. Risk limits and the halt flag do not block it. '
        + 'Two-step like place_order: the first call previews, the second '
        + 'with confirmationToken submits.',
      inputSchema: {
        market: marketArg.optional().describe('Required for a preview. Omit when confirming with a token alone.'),
        percent: z.number().min(1).max(100).default(100).describe('Share of the position to close.'),
        type: z.enum(['market', 'limit']).default('market'),
        price: z.number().positive().optional().describe('Limit price when type="limit".'),
        maxSlippagePct: z.number().positive().max(50).optional().describe('Market close: worst acceptable price, as an IOC limit.'),
        confirmationToken: z.string().min(1).optional()
          .describe('Omit for a preview. Pass it alone to close exactly what was previewed.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    writeTool('close_position', async (args) => {
      const config = loadConfig();

      const replay = args.confirmationToken != null && args.market == null
        ? ctx.previews.peek(args.confirmationToken)
        : null;
      if (replay && replay.payload.tool !== 'close_position') {
        throw new ToolError(
          'preview_mismatch',
          'That token was issued by place_order. Confirm it there, or request a new close_position preview.',
        );
      }

      let order: PlaceOrderRequest;
      if (replay) {
        order = replay.payload.order;
      } else {
        if (args.market == null) {
          throw new ToolError(
            'validation',
            'market is required to price a close. To submit one already previewed, pass only its confirmationToken.',
          );
        }
        const market = await ctx.venue.market(args.market);
        const positions = await ctx.venue.positions(true);
        const position = positions.find((candidate) => candidate.marketId === market.id);
        if (!position || !(position.size > 0)) {
          throw new ToolError('validation', `No open position in ${market.symbol}. Nothing to close.`);
        }
        if (args.type === 'limit' && args.price == null) {
          throw new ToolError('validation', 'A limit close needs a price.');
        }

        let size: number;
        try {
          size = closeQuantity(
            position.size,
            args.percent / 100,
            market.quantityDecimals ?? 4,
            market.minOrderSize,
          );
        } catch (error) {
          throw new ToolError('validation', error instanceof Error ? error.message : String(error));
        }

        order = {
          marketId: market.id,
          // Closing a long sells, closing a short buys.
          side: position.side === 'long' ? 'sell' : 'buy',
          type: args.type as OrderType,
          size,
          leverage: position.leverage,
          marginMode: position.marginMode,
          reduceOnly: true,
          ...(args.price != null ? { price: args.price } : {}),
          ...(args.maxSlippagePct != null ? { maxSlippagePct: args.maxSlippagePct } : {}),
        };
      }

      const pre = await preflight(ctx, config, order);
      if (!args.confirmationToken) {
        const preview = ctx.previews.create({
          fingerprint: pre.fingerprint,
          clientOrderId: '',
          payload: { preview: pre.preview, order: pre.order, tool: 'close_position' },
          ttlMs: config.previewTtlMs,
        });
        return {
          value: {
            stage: 'preview',
            submitted: false,
            note: 'Nothing has been sent. To submit exactly this, call close_position again with only confirmationToken.',
            closing: {
              market: pre.market.symbol,
              closingSide: pre.order.side,
              percent: args.percent,
              closingSize: pre.preview.size,
              markPrice: pre.preview.referencePrice,
              existingPositionLiquidationPrice: pre.preview.existingPositionLiquidationPrice,
            },
            preview: pre.preview,
            confirmationToken: preview.token,
            tokenExpiresAt: new Date(preview.expiresAt).toISOString(),
            tokenTtlMs: config.previewTtlMs,
          },
          detail: `preview close ${args.percent}% of ${pre.market.symbol} via ${pre.order.side}`,
        };
      }

      try {
        ctx.previews.consume(args.confirmationToken, pre.fingerprint);
      } catch (error) {
        if (error instanceof ToolError && error.code === 'preview_expired') {
          const fresh = ctx.previews.create({
            fingerprint: pre.fingerprint,
            clientOrderId: '',
            payload: { preview: pre.preview, order: pre.order, tool: 'close_position' },
            ttlMs: config.previewTtlMs,
          });
          return {
            value: {
              stage: 'preview',
              submitted: false,
              previousPreviewExpired: true,
              note: 'That preview expired before it was confirmed, so NOTHING WAS SENT and this is a fresh one priced '
                + 'just now. Check the numbers, then confirm with the new confirmationToken.',
              preview: pre.preview,
              confirmationToken: fresh.token,
              tokenExpiresAt: new Date(fresh.expiresAt).toISOString(),
              tokenTtlMs: config.previewTtlMs,
            },
            detail: `re-preview close ${pre.market.symbol} ${pre.preview.size}`,
          };
        }
        throw error;
      }
      const outcome = await submit(ctx, pre, config);
      return {
        value: {
          stage: 'submitted',
          submitted: true,
          clientOrderId: outcome.clientOrderId,
          venueStatus: outcome.venueStatus,
          message: outcome.message,
          closedSize: pre.preview.size,
          order: outcome.order,
        },
        clientOrderId: outcome.clientOrderId,
        detail: `close ${pre.market.symbol} ${pre.preview.size} -> ${outcome.venueStatus}`,
      };
    }),
  );

  server.registerTool(
    'set_leverage',
    {
      title: 'Set leverage and margin mode',
      description:
        'Set account leverage and margin mode for one instrument. Capped by this server\'s maxLeverage as well as '
        + 'the instrument\'s own maximum and its leverage tiers. The setting is read back from the venue before this '
        + 'reports success.',
      inputSchema: {
        market: marketArg,
        leverage: z.number().positive(),
        marginMode: z.enum(['isolated', 'cross']).default('isolated'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    writeTool('set_leverage', async (args) => {
      const config = loadConfig();
      const market = await ctx.venue.market(args.market);
      // Raising leverage increases risk, so the halt flag and the allowed-market
      // list apply. Lowering it is still gated: the venue rejects a change that
      // conflicts with open exposure either way, and an agent that may not trade
      // a market has no business changing its risk settings.
      assertNotHalted(readHalt(), { reduceOnly: false });
      assertMarketAllowed(config, market);
      if (args.leverage > config.maxLeverage) {
        throw new ToolError(
          'risk_limit',
          `Leverage ${args.leverage}x exceeds this server's maxLeverage of ${config.maxLeverage}x. Nothing was changed.`,
          { limit: 'maxLeverage', configured: config.maxLeverage, requested: args.leverage },
        );
      }
      if (args.leverage > market.maxLeverage) {
        throw new ToolError(
          'validation',
          `Max leverage for ${market.symbol} is ${market.maxLeverage}x. Nothing was changed.`,
          { instrumentMax: market.maxLeverage, requested: args.leverage },
        );
      }
      if (args.marginMode === 'cross' && market.isolatedOnly) {
        throw new ToolError('validation', `${market.symbol} supports isolated margin only.`);
      }
      const session = await ctx.venue.authed();
      const outcome = await ensureLeverage(session, {
        instrumentId: ctx.venue.instrumentIdOf(market),
        leverage: args.leverage,
        crossMargin: args.marginMode === 'cross',
      });
      ctx.venue.invalidateAccount();
      return {
        value: { market: market.symbol, leverage: args.leverage, marginMode: args.marginMode, outcome },
        detail: `${market.symbol} -> ${args.leverage}x ${args.marginMode} (${outcome})`,
      };
    }),
  );

  server.registerTool(
    'halt_trading',
    {
      title: 'Halt or resume trading',
      description:
        'The kill switch. While halted, place_order and set_leverage refuse; reduce-only orders, close_position, '
        + 'cancel_order and cancel_all keep working. Reduce-only submissions still need builder attribution. The flag is a file, so it '
        + 'survives a restart of this server and can also be set or cleared from a terminal. Read it back any time '
        + 'with session_status.',
      inputSchema: {
        halted: z.boolean().describe('true halts new and increasing orders; false resumes.'),
        reason: z.string().min(1).max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    writeTool('halt_trading', async (args) => {
      const before = readHalt();
      const after = setHalt(args.halted, args.reason);
      return {
        value: {
          halt: after,
          changed: before.halted !== after.halted,
          effect: after.halted
            ? 'New and increasing orders are refused. Reduce-only orders bypass the risk halt but still need builder attribution; cancels remain available.'
            : 'Trading is allowed again, subject to the risk limits.',
        },
        detail: `halted=${after.halted}${after.reason ? ` (${after.reason})` : ''}`,
      };
    }),
  );
}
