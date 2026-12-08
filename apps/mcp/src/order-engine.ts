/**
 * The order path: preflight, preview, confirm, and what happens when the venue
 * answer is unreadable.
 *
 * Pricing, quantization, pre-trade validation and the wire request all come
 * from the web app's own modules, so an order placed through an agent is built
 * the same way as one placed in the terminal UI.
 */
import { effectiveBuilderFeeRate } from './builder.js';
import type { PerpsBook, PlacePerpsOrderRequest, PlacePerpsOrderWithTpSlRequest } from '@polymarket/client';
import type { Market, Order, PlaceOrderRequest, Position, Wallet } from '@polyperp/shared';
import { calcInitialMargin, calcLiquidationPrice, quantize } from '@polyperp/shared';
import { aggressiveLimitPrice, buildPlaceOrderRequest, exposureFor, orderStatusMessage, validateOrderPreTrade } from '@/lib/polymarket/orders';
import { orderFingerprint } from '@/lib/client-order-id';
import type { RiskConfig } from './config.js';
import { readHalt } from './halt.js';
import {
  assertLeverageWithinConfig,
  assertMarketAllowed,
  assertNotHalted,
  assertBuilderAttribution,
  enforceOrderLimits,
  openNotionalUsd,
} from './risk.js';
import { ToolError, UnconfirmedOrderError, toToolError } from './errors.js';
import type { OrderPreview } from './types.js';
import type { ServerContext } from './context.js';
import { ensureLeverage } from './leverage.js';

export type PreflightResult = {
  market: Market;
  order: PlaceOrderRequest;
  fingerprint: string;
  preview: OrderPreview;
  book: PerpsBook | null;
};

/**
 * Everything that can be checked without signing. Runs for both the preview
 * call and the confirm call — the confirm re-runs it so a limit that has since
 * been tightened, a halt that has since been set, or a market that has since
 * moved against the account still stops the order.
 */
export async function preflight(
  ctx: ServerContext,
  config: RiskConfig,
  input: PlaceOrderRequest,
  opts: { sizeUsd?: number } = {},
): Promise<PreflightResult> {
  const halt = readHalt();
  const reduceOnly = input.reduceOnly ?? false;
  const market = await ctx.venue.market(input.marketId);

  // Categorical refusals first, so a halted or out-of-scope request costs no
  // venue reads at all. The size-dependent limits need a price and run below.
  assertNotHalted(halt, { reduceOnly });
  assertMarketAllowed(config, market);
  assertLeverageWithinConfig(config, input.leverage);
  // Attribution is a categorical refusal too, but it needs the session, so it
  // runs after the cheap local checks and before anything is priced.
  assertBuilderAttribution(await ctx.venue.refreshBuilderPolicy(), { reduceOnly });

  const order: PlaceOrderRequest = { ...input, marketId: market.id };
  const book = await ctx.venue.bookOrNull(market);
  const priceDecimals = market.priceDecimals ?? 2;
  const quantityDecimals = market.quantityDecimals ?? 4;

  const { referencePrice, referencePriceSource } = referenceFor(order, market, book, priceDecimals);
  if (!(referencePrice > 0)) {
    throw new ToolError(
      'venue_unreachable',
      `No usable price for ${market.symbol}: the order book could not be read and the venue reported no mark price. `
        + 'Nothing was sent and no price is being assumed.',
    );
  }

  // A size given in USD is converted here, against the same reference price the
  // preview reports, so the notional an agent asked for is the notional it is
  // shown. Doing it any earlier would need a second price read.
  if (opts.sizeUsd != null) {
    order.size = opts.sizeUsd / referencePrice;
    if (!(order.size > 0)) {
      throw new ToolError(
        'validation',
        `sizeUsd ${opts.sizeUsd} is too small to buy any ${market.symbol} at ${referencePrice}. Nothing was sent.`,
      );
    }
  }

  const [wallet, positions, openOrders, dailyPnl] = await Promise.all([
    ctx.venue.wallet(true),
    ctx.venue.positions(true),
    ctx.venue.openOrders(),
    ctx.venue.dailyPnl(true),
  ]);

  // The venue's own pre-trade rules (min notional, close-only, notional caps,
  // leverage tiers, order count, margin) before ours.
  try {
    validateOrderPreTrade(order, market, wallet, referencePrice, exposureFor(market, positions, openOrders));
  } catch (error) {
    throw new ToolError('validation', error instanceof Error ? error.message : String(error));
  }

  const size = quantize(order.size, quantityDecimals, 'down');
  const notionalUsd = size * referencePrice;
  const currentOpenNotionalUsd = openNotionalUsd(positions);

  enforceOrderLimits({
    config,
    halt,
    market,
    leverage: order.leverage,
    notionalUsd,
    currentOpenNotionalUsd,
    dailyPnl,
    reduceOnly,
  });

  const preview = await buildPreview(ctx, {
    market,
    order,
    size,
    referencePrice,
    referencePriceSource,
    notionalUsd,
    wallet,
    positions,
    currentOpenNotionalUsd,
    priceDecimals,
  });

  return { market, order, fingerprint: orderFingerprint(order), preview, book };
}

function referenceFor(
  order: PlaceOrderRequest,
  market: Market,
  book: PerpsBook | null,
  priceDecimals: number,
): { referencePrice: number; referencePriceSource: OrderPreview['referencePriceSource'] } {
  if (order.type === 'limit' && order.price != null && order.price > 0) {
    return { referencePrice: order.price, referencePriceSource: 'limit_price' };
  }
  const quoted = order.side === 'buy' ? book?.asks?.[0]?.price : book?.bids?.[0]?.price;
  const hasQuote = quoted != null && Number.isFinite(Number.parseFloat(String(quoted)));
  return {
    referencePrice: Number.parseFloat(aggressiveLimitPrice(order.side, book, market.markPrice, priceDecimals)),
    referencePriceSource: hasQuote ? 'best_quote' : 'mark_price',
  };
}

async function buildPreview(
  ctx: ServerContext,
  args: {
    market: Market;
    order: PlaceOrderRequest;
    size: number;
    referencePrice: number;
    referencePriceSource: OrderPreview['referencePriceSource'];
    notionalUsd: number;
    wallet: Wallet;
    positions: Position[];
    currentOpenNotionalUsd: number;
    priceDecimals: number;
  },
): Promise<OrderPreview> {
  const builder = ctx.venue.builderState();
  const builderFeeRate = (args.order.reduceOnly ?? false) || builder.sessionTaggedBuilder == null
    ? 0
    : effectiveBuilderFeeRate(builder.settings, builder.approved, builder.approvedRate);
  const { market, order, size, referencePrice, notionalUsd, wallet, positions } = args;
  const reduceOnly = order.reduceOnly ?? false;
  const initialMarginUsd = reduceOnly ? 0 : calcInitialMargin(notionalUsd, order.leverage);
  const existing = positions.find((position) => position.marketId === market.id);

  // Liquidation price for THIS order standing alone. With a position already
  // open in the market the real figure depends on the blended entry and the
  // account's cross margin, which only the venue can compute — so that case is
  // reported as unknown with the existing position's own figure alongside,
  // rather than an estimate that would read as authoritative.
  const standalone = !existing && !reduceOnly;
  const estimatedLiquidationPrice = standalone
    ? round(
        calcLiquidationPrice(
          order.side === 'buy' ? 'long' : 'short',
          referencePrice,
          order.leverage,
          market.maintenanceMarginPct,
        ),
        args.priceDecimals,
      )
    : null;
  const liquidationPriceBasis = standalone
    ? `estimate for this order alone, at entry ${referencePrice} and MMR ${market.maintenanceMarginPct}`
    : reduceOnly
      ? 'not applicable: reduce-only order'
      : 'unknown: a position is already open in this market, so the venue recomputes liquidation from the blended entry';

  const fee = await estimateFee(ctx, market, notionalUsd, order);

  return {
    market: market.symbol,
    marketId: market.id,
    side: order.side,
    type: order.type,
    timeInForce: order.timeInForce ?? 'GTC',
    marginMode: order.marginMode,
    leverage: order.leverage,
    postOnly: order.postOnly ?? false,
    reduceOnly,
    size,
    referencePrice,
    referencePriceSource: args.referencePriceSource,
    limitPrice: order.type === 'limit' ? (order.price ?? referencePrice) : null,
    notionalUsd: round(notionalUsd, 2),
    initialMarginUsd: round(initialMarginUsd, 2),
    estimatedLiquidationPrice,
    liquidationPriceBasis,
    existingPositionLiquidationPrice: existing?.liquidationPrice ?? null,
    estimatedFeeUsd: fee.estimatedFeeUsd,
    feeRate: fee.feeRate,
    feeEstimateUnavailableReason: fee.unavailableReason,
    // The PerpsX builder fee is charged on top of the venue fee, at the lower
    // of the builder's rate and this account's approved cap.
    builderFeeRate: builderFeeRate,
    builderFeeUsd: round(notionalUsd * builderFeeRate, 4),
    attributedBuilder: builderFeeRate > 0 ? (builder.sessionTaggedBuilder ?? null) : null,
    walletAvailableUsd: round(wallet.availableBalance, 2),
    openNotionalUsdBefore: round(args.currentOpenNotionalUsd, 2),
    openNotionalUsdAfter: round(args.currentOpenNotionalUsd + (reduceOnly ? -notionalUsd : notionalUsd), 2),
    takeProfitPrice: order.takeProfitPrice ?? null,
    stopLossPrice: order.stopLossPrice ?? null,
    maxSlippagePct: order.maxSlippagePct ?? null,
  };
}

/**
 * Fee estimate from the venue's published schedule. Returns nulls and a reason
 * when the schedule cannot be read or has no entry for this market — a made-up
 * fee in a confirmation screen is worse than an absent one.
 */
async function estimateFee(
  ctx: ServerContext,
  market: Market,
  notionalUsd: number,
  order: PlaceOrderRequest,
): Promise<{ estimatedFeeUsd: number | null; feeRate: number | null; unavailableReason: string | null }> {
  // A GTC post-only limit expects the maker rate; anything that crosses pays taker.
  const maker = order.type === 'limit' && (order.postOnly ?? false);
  try {
    const schedule = await ctx.venue.public().fetchPerpsFees();
    const category = (market.venueCategory ?? market.assetClass).toLowerCase();
    const entry =
      schedule.find((row) => String(row.category).toLowerCase() === category)
      ?? (schedule.length === 1 ? schedule[0] : undefined);
    if (!entry) {
      return {
        estimatedFeeUsd: null,
        feeRate: null,
        unavailableReason: `the venue fee schedule has no entry for category "${category}"`,
      };
    }
    const rate = Number.parseFloat(String(maker ? entry.makerFeeRate : entry.takerFeeRate));
    if (!Number.isFinite(rate)) {
      return { estimatedFeeUsd: null, feeRate: null, unavailableReason: 'the venue fee schedule returned an unreadable rate' };
    }
    return { estimatedFeeUsd: round(notionalUsd * rate, 4), feeRate: rate, unavailableReason: null };
  } catch (error) {
    return {
      estimatedFeeUsd: null,
      feeRate: null,
      unavailableReason: `the venue fee schedule could not be read (${error instanceof Error ? error.name : 'error'})`,
    };
  }
}

export type SubmitOutcome = {
  submitted: true;
  clientOrderId: string;
  order: Order;
  venueStatus: string;
  message: string;
  leverage: string;
};

/**
 * Sign and send. Everything before this point is reversible; nothing after the
 * `placeOrder` call is.
 */
export async function submit(
  ctx: ServerContext,
  pre: PreflightResult,
  config: RiskConfig,
): Promise<SubmitOutcome> {
  const session = await ctx.venue.authed();
  const instrumentId = ctx.venue.instrumentIdOf(pre.market);

  const leverage = await ensureLeverage(session, {
    instrumentId,
    leverage: pre.order.leverage,
    crossMargin: pre.order.marginMode === 'cross',
  });

  // The duplicate guard reserves the client order id and persists it. From here
  // an identical order is refused rather than sent twice.
  const record = ctx.orders.reserve(pre.order);
  let sent = false;
  try {
    const request = buildPlaceOrderRequest(pre.market, pre.order, pre.book, record.clientOrderId);
    const hasTpSl =
      (pre.order.takeProfitPrice != null && pre.order.takeProfitPrice > 0)
      || (pre.order.stopLossPrice != null && pre.order.stopLossPrice > 0);

    enforceOrderLimits({
      config,
      halt: readHalt(),
      market: pre.market,
      leverage: pre.order.leverage,
      notionalUsd: pre.preview.notionalUsd,
      currentOpenNotionalUsd: pre.preview.openNotionalUsdBefore,
      dailyPnl: await ctx.venue.dailyPnl(),
      reduceOnly: pre.order.reduceOnly ?? false,
    });

    // Last check before the point of no return: refresh the builder config,
    // tagged session and approval after all slow preflight reads. A preview may
    // be seconds old and a trader may have revoked consent since then.
    const builderState = await ctx.venue.refreshBuilderPolicy({ force: true });
    assertBuilderAttribution(builderState, { reduceOnly: pre.order.reduceOnly ?? false });

    // Refreshing policy can replace a stale or untagged session. Read the
    // active session only after that refresh so the signed order uses the tag
    // whose approval was just verified.
    const activeSession = await ctx.venue.authed();
    ctx.orders.markSubmitted(record.fingerprint);
    sent = true;
    const result = hasTpSl
      ? await activeSession.placeOrder(request as PlacePerpsOrderWithTpSlRequest)
      : await activeSession.placeOrder(request as PlacePerpsOrderRequest);
    const mapped = ctx.venue.mapOrder(result.order, await ctx.venue.markets());
    ctx.orders.markResolved(record.fingerprint, mapped.id, String(result.order.status));
    ctx.venue.invalidateAccount();
    return {
      submitted: true,
      clientOrderId: record.clientOrderId,
      order: mapped,
      venueStatus: String(result.order.status),
      message: orderStatusMessage(String(result.order.status), mapped.filledSize, mapped.size),
      leverage,
    };
  } catch (error) {
    ctx.venue.invalidateAccount();
    if (!sent) {
      // Nothing was signed, so the fingerprint is free again.
      ctx.orders.release(record.fingerprint);
      throw toToolError(error, 'venue_rejected');
    }
    return await recover(ctx, record.fingerprint, record.clientOrderId, error);
  }
}

/**
 * The order was signed and sent but the reply could not be read.
 *
 * Reading the order back by its client order id is safe to repeat; resending is
 * not. If the venue has it, report what it says. If it does not answer, the
 * result is `unconfirmed` — never "failed", and never "filled" — and the id
 * stays reserved so an identical retry is refused.
 */
async function recover(
  ctx: ServerContext,
  fingerprint: string,
  clientOrderId: string,
  cause: unknown,
): Promise<SubmitOutcome> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const [match] = await ctx.venue.ordersByClientOrderId(clientOrderId);
      if (match) {
        ctx.orders.markResolved(fingerprint, match.id, match.venueStatus ?? match.status);
        if (match.status === 'rejected') {
          ctx.orders.markResolved(fingerprint, match.id, match.venueStatus ?? 'rejected');
          throw new ToolError(
            'venue_rejected',
            `The venue rejected this order (${match.venueStatus ?? 'rejected'}). Nothing is open from it.`,
            { clientOrderId },
          );
        }
        return {
          submitted: true,
          clientOrderId,
          order: match,
          venueStatus: match.venueStatus ?? match.status,
          message: `Acknowledgement was unreadable; recovered by client order id. ${orderStatusMessage(
            match.venueStatus ?? match.status,
            match.filledSize,
            match.size,
          )}`,
          leverage: 'already_set',
        };
      }
    } catch (error) {
      if (error instanceof ToolError) throw error;
      // Fall through to another attempt, then to unconfirmed.
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
  }
  const detail = cause instanceof Error ? cause.message : String(cause);
  ctx.orders.markIndeterminate(fingerprint, detail);
  throw new UnconfirmedOrderError(clientOrderId, detail);
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
