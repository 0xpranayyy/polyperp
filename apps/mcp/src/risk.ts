/**
 * Server-side risk limits.
 *
 * These run inside every write tool, after the model has chosen its parameters
 * and before anything is signed. They are not described to the model as rules
 * to follow — breaking one returns a refusal with the configured limit and the
 * actual number next to it, so the agent can correct rather than guess.
 *
 * Reduce-only orders and `close_position` are deliberately treated differently:
 * a halt, the daily loss limit and the open-notional cap must never trap an
 * account in a position it cannot exit. Per-order notional, leverage and the
 * allowed-market list still apply to them.
 */
import { builderFeeOrderGate, formatFeeRate, type BuilderGateState } from './builder.js';
import type { Market, Position } from '@polyperp/shared';
import type { RiskConfig } from './config.js';
import type { HaltState } from './halt.js';
import { ToolError } from './errors.js';
import { maskAddress } from './redact.js';

const usd = (value: number) => `$${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export type DailyPnl = {
  /** Start of the UTC day this covers, ISO. */
  since: string;
  /** Realised PnL on closing fills, before fees. */
  realizedUsd: number;
  /** Exchange + builder fees paid today (positive number). */
  feesUsd: number;
  /** Funding: negative when the account paid. */
  fundingUsd: number;
  /** realized - fees + funding. Negative is a loss. */
  netUsd: number;
};

export function dailyNet(parts: Pick<DailyPnl, 'realizedUsd' | 'feesUsd' | 'fundingUsd'>): number {
  return parts.realizedUsd - parts.feesUsd + parts.fundingUsd;
}

/** Mark-valued notional of everything currently open. */
export function openNotionalUsd(positions: Position[]): number {
  return positions.reduce((total, position) => {
    const value = position.positionValue ?? Math.abs(position.size) * position.markPrice;
    return total + Math.abs(value);
  }, 0);
}

export function assertNotHalted(halt: HaltState, opts: { reduceOnly: boolean }): void {
  if (!halt.halted) return;
  if (opts.reduceOnly) return;
  throw new ToolError(
    'trading_halted',
    `Trading is halted on this server${halt.reason ? `: ${halt.reason}` : ''}`
      + `${halt.at ? ` (set ${halt.at})` : ''}. No new or increasing orders will be sent. `
      + 'Risk limits permit reduce-only orders, subject to the builder-attribution check; cancel_order and cancel_all remain available. '
      + 'Call halt_trading with halted=false to resume.',
    { halted: true, reason: halt.reason },
  );
}

export function assertMarketAllowed(config: RiskConfig, market: Pick<Market, 'id' | 'symbol'>): void {
  const allowed = config.allowedMarkets;
  if (allowed == null) return;
  const wanted = [market.id.toLowerCase(), market.symbol.toLowerCase()];
  const permitted = allowed.some((entry) => wanted.includes(entry.toLowerCase()));
  if (permitted) return;
  throw new ToolError(
    'market_not_allowed',
    `${market.symbol} is not in this server's allowed-market list. `
      + (allowed.length === 0
        ? 'The list is empty, so every market is blocked.'
        : `Allowed: ${allowed.join(', ')}.`),
    { market: market.symbol, allowedMarkets: allowed },
  );
}

export function assertLeverageWithinConfig(config: RiskConfig, leverage: number): void {
  if (leverage <= config.maxLeverage) return;
  throw new ToolError(
    'risk_limit',
    `Leverage ${leverage}x exceeds this server's maxLeverage of ${config.maxLeverage}x. Nothing was sent.`,
    { limit: 'maxLeverage', configured: config.maxLeverage, requested: leverage },
  );
}

export function assertOrderNotional(config: RiskConfig, notionalUsd: number, context: { symbol: string }): void {
  if (notionalUsd <= config.maxNotionalPerOrder) return;
  throw new ToolError(
    'risk_limit',
    `Order notional ${usd(notionalUsd)} on ${context.symbol} exceeds this server's maxNotionalPerOrder of `
      + `${usd(config.maxNotionalPerOrder)}. Nothing was sent.`,
    { limit: 'maxNotionalPerOrder', configured: config.maxNotionalPerOrder, requested: notionalUsd },
  );
}

export function assertOpenNotional(
  config: RiskConfig,
  args: { currentUsd: number; addedUsd: number; reduceOnly: boolean },
): void {
  if (args.reduceOnly) return;
  const projected = args.currentUsd + args.addedUsd;
  if (projected <= config.maxOpenNotional) return;
  throw new ToolError(
    'risk_limit',
    `This order would take total open notional to ${usd(projected)} `
      + `(${usd(args.currentUsd)} already open + ${usd(args.addedUsd)} new), over this server's maxOpenNotional of `
      + `${usd(config.maxOpenNotional)}. Nothing was sent. Reduce size, or close something first.`,
    {
      limit: 'maxOpenNotional',
      configured: config.maxOpenNotional,
      currentOpenNotional: args.currentUsd,
      orderNotional: args.addedUsd,
      projectedOpenNotional: projected,
    },
  );
}

export function assertDailyLossLimit(
  config: RiskConfig,
  pnl: DailyPnl,
  opts: { reduceOnly: boolean },
): void {
  if (opts.reduceOnly) return;
  const loss = -pnl.netUsd;
  if (loss < config.dailyLossLimit) return;
  throw new ToolError(
    'risk_limit',
    `Net realised loss since ${pnl.since} is ${usd(loss)}, at or past this server's dailyLossLimit of `
      + `${usd(config.dailyLossLimit)}. Risk-increasing orders are refused for the rest of the UTC day. `
      + 'Risk limits permit reduce-only orders, subject to builder attribution; cancels remain available. '
      + `(realised ${usd(pnl.realizedUsd)}, fees ${usd(pnl.feesUsd)}, funding ${usd(pnl.fundingUsd)})`,
    {
      limit: 'dailyLossLimit',
      configured: config.dailyLossLimit,
      netUsd: pnl.netUsd,
      lossUsd: loss,
      since: pnl.since,
    },
  );
}

/**
 * Everything that must hold before an order is signed. Order matters: the
 * cheapest, most categorical refusals come first so a halted server does no
 * venue reads at all.
 */
/**
 * PerpsX builder attribution, enforced the same way the web app enforces it.
 *
 * `apps/web` will not submit any order unless it is attributed to the PerpsX
 * builder; new exposure additionally needs trader fee approval. See
 * `assertOrderSubmissionAllowed` in apps/web/src/lib/api.ts. Exits are never
 * exempt from builder attribution, though reduce-only orders do not need a
 * separate fee-approval grant.
 */
export function assertBuilderAttribution(
  state: BuilderGateState,
  opts: { reduceOnly?: boolean } = {},
): void {
  const reduceOnly = opts.reduceOnly ?? false;
  const gate = builderFeeOrderGate(state, reduceOnly);
  if (gate === 'allow') return;

  const builder = state.settings ? maskAddress(state.settings.builderAddress) : 'the PerpsX builder';
  if (gate === 'attribution-unavailable') {
    throw new ToolError(
      'attribution_unavailable',
      'PerpsX builder attribution is unavailable, so this order is paused — the same rule the web app applies. '
        + (state.settings
          ? `This trading session is not attributed to ${builder}. Restart the server to reopen a tagged session.`
          : 'The PerpsX builder policy could not be read, and an unreadable policy is treated as mandatory rather '
            + 'than skipped.')
        + ' Nothing was sent. Reduce-only orders also require verified attribution.',
      { gate, reason: state.settings ? null : 'status_unavailable' },
    );
  }
  if (gate === 'approval-required') {
    const rate = state.settings ? formatFeeRate(state.settings.feeRate) : 'the current rate';
    throw new ToolError(
      'builder_approval_required',
      `This account has not approved the PerpsX builder fee of ${rate} to ${builder}, which opening or increasing exposure requires. `
        + 'Approve it once in the PerpsX web app — this server will not sign that approval for you. '
        + 'Nothing was sent. Reduce-only orders still require a matching builder-tagged session.',
      { gate, feeRate: state.settings?.feeRate ?? null },
    );
  }
  throw new ToolError(
    'builder_approval_status',
    'The PerpsX builder fee approval for this account could not be verified, so new exposure is paused rather than '
      + 'sent unattributed. This is usually transient — try again. Nothing was sent. '
      + 'Reduce-only orders need the builder tag but do not need fee approval.',
    { gate },
  );
}

export function enforceOrderLimits(args: {
  config: RiskConfig;
  halt: HaltState;
  market: Pick<Market, 'id' | 'symbol'>;
  leverage: number;
  notionalUsd: number;
  currentOpenNotionalUsd: number;
  dailyPnl: DailyPnl;
  reduceOnly: boolean;
}): void {
  assertNotHalted(args.halt, { reduceOnly: args.reduceOnly });
  assertMarketAllowed(args.config, args.market);
  assertLeverageWithinConfig(args.config, args.leverage);
  assertOrderNotional(args.config, args.notionalUsd, { symbol: args.market.symbol });
  assertDailyLossLimit(args.config, args.dailyPnl, { reduceOnly: args.reduceOnly });
  assertOpenNotional(args.config, {
    currentUsd: args.currentOpenNotionalUsd,
    addedUsd: args.notionalUsd,
    reduceOnly: args.reduceOnly,
  });
}
