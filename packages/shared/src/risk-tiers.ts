/**
 * Leverage tiers and notional caps.
 *
 * Docs: /perps/learn-about-trading/margin
 *
 * Leverage tiers cap the leverage available as a position grows. The cap is
 * enforced against WORST-CASE position notional — the position plus resting
 * orders on the heavier side — not against the order in isolation. An order
 * that would push worst-case notional into a tier whose `max_leverage` is below
 * the account's configured leverage is rejected with `invalid_leverage`, and the
 * account must lower its leverage setting first.
 *
 * Configured leverage applies to the entire notional, not bracket by bracket,
 * so there is no blended rate to compute.
 */

import type { Market, RiskTier } from './types';

/**
 * Max leverage permitted at a given worst-case notional. Tiers are
 * `lowerBound`-inclusive; the applicable tier is the last one whose bound the
 * notional has reached. Falls back to the instrument maximum when no ladder is
 * published.
 */
export function maxLeverageAtNotional(
  notional: number,
  tiers: RiskTier[] | undefined,
  instrumentMax: number,
): number {
  if (!tiers?.length) return instrumentMax;

  let applicable = instrumentMax;
  for (const tier of [...tiers].sort((a, b) => a.lowerBound - b.lowerBound)) {
    if (notional >= tier.lowerBound) applicable = tier.maxLeverage;
    else break;
  }
  return Math.min(applicable, instrumentMax);
}

/**
 * Largest worst-case notional that still permits `leverage`. Returns Infinity
 * when the top tier allows it. Use this to tell a user how much more they can
 * add before they must step leverage down.
 */
export function maxNotionalAtLeverage(
  leverage: number,
  tiers: RiskTier[] | undefined,
  instrumentMax: number,
): number {
  if (leverage > instrumentMax) return 0;
  if (!tiers?.length) return Infinity;

  const sorted = [...tiers].sort((a, b) => a.lowerBound - b.lowerBound);
  // The ceiling is the bound of the first tier that can no longer carry this
  // leverage; everything below that bound is fine.
  for (const tier of sorted) {
    if (tier.maxLeverage < leverage) return tier.lowerBound;
  }
  return Infinity;
}

export type LeverageCheck =
  | { ok: true }
  | {
      ok: false;
      reason: 'exceeds_instrument_max' | 'exceeds_tier_max';
      /** Leverage actually permitted at this notional. */
      permitted: number;
      /** Worst-case notional the check was run against. */
      notional: number;
      /** Notional ceiling for the requested leverage, when one applies. */
      notionalCeiling?: number;
    };

/**
 * Pre-flight equivalent of the exchange's `invalid_leverage` check.
 *
 * `worstCaseNotional` must be the heavier side of (existing position + resting
 * orders + this order), not just this order.
 */
export function checkLeverage(
  leverage: number,
  worstCaseNotional: number,
  market: Pick<Market, 'maxLeverage' | 'riskTiers'>,
): LeverageCheck {
  if (leverage > market.maxLeverage) {
    return {
      ok: false,
      reason: 'exceeds_instrument_max',
      permitted: market.maxLeverage,
      notional: worstCaseNotional,
    };
  }

  const permitted = maxLeverageAtNotional(worstCaseNotional, market.riskTiers, market.maxLeverage);
  if (leverage > permitted) {
    return {
      ok: false,
      reason: 'exceeds_tier_max',
      permitted,
      notional: worstCaseNotional,
      notionalCeiling: maxNotionalAtLeverage(leverage, market.riskTiers, market.maxLeverage),
    };
  }

  return { ok: true };
}

/**
 * Worst-case notional for a leverage check: the heavier of the two sides once
 * this order is added to the existing position and resting orders.
 *
 * `signedPositionSize` is positive for long. `restingBuy`/`restingSell` are
 * absolute resting quantities on each side.
 */
export function worstCaseNotional(
  signedPositionSize: number,
  restingBuy: number,
  restingSell: number,
  price: number,
): number {
  const longSide = Math.abs(signedPositionSize + restingBuy);
  const shortSide = Math.abs(signedPositionSize - restingSell);
  return Math.max(longSide, shortSide) * price;
}

export type NotionalCapCheck =
  | { ok: true }
  | { ok: false; cap: number; kind: 'market' | 'limit' };

/**
 * `max_market_notional` / `max_limit_notional` per instrument. Checking these
 * client-side turns a round-trip rejection into an inline message.
 */
export function checkNotionalCap(
  notional: number,
  orderType: 'market' | 'limit',
  market: Pick<Market, 'maxMarketNotional' | 'maxLimitNotional'>,
): NotionalCapCheck {
  const cap = orderType === 'market' ? market.maxMarketNotional : market.maxLimitNotional;
  if (cap == null || !Number.isFinite(cap) || notional <= cap) return { ok: true };
  return { ok: false, cap, kind: orderType };
}
