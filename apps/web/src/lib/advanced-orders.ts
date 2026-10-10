/**
 * Scale (ladder) and TWAP order planning. Pure: the network side lives in
 * api.placeScaleOrders and lib/twap.ts.
 */
import { formatQuantized } from '@polyperp/shared';

export class PlanError extends Error {}

export interface LadderLeg { price: number; size: number }

const floorTo = (v: number, decimals: number) => Math.floor(v * 10 ** decimals + 1e-9) / 10 ** decimals;

/**
 * Evenly spaced limit orders from `fromPrice` to `toPrice` with the total size
 * split evenly. Sizes round down to the lot precision (remainder on the last
 * leg); prices use venue precision (decimals and 5 significant figures).
 */
export function buildLadder(input: {
  fromPrice: number; toPrice: number; count: number; totalSize: number;
  priceDecimals: number; quantityDecimals: number; minSize: number;
}): LadderLeg[] {
  const { fromPrice, toPrice, count, totalSize, priceDecimals, quantityDecimals, minSize } = input;
  if (!(fromPrice > 0) || !(toPrice > 0)) throw new PlanError('Enter both prices');
  if (fromPrice === toPrice) throw new PlanError('Choose two different prices');
  if (!Number.isInteger(count) || count < 2 || count > 20) throw new PlanError('Use between 2 and 20 orders');
  if (!(totalSize > 0)) throw new PlanError('Enter a total size');
  const each = floorTo(totalSize / count, quantityDecimals);
  if (each < minSize || each <= 0) throw new PlanError(`Each order would be ${each}, below the minimum size of ${minSize}. Use fewer orders or a larger size.`);
  const legs: LadderLeg[] = [];
  let used = 0;
  for (let i = 0; i < count; i++) {
    const raw = fromPrice + ((toPrice - fromPrice) * i) / (count - 1);
    const price = Number(formatQuantized(raw, priceDecimals, 'nearest'));
    const size = i === count - 1 ? floorTo(totalSize - used, quantityDecimals) : each;
    used += size;
    legs.push({ price, size });
  }
  const prices = new Set(legs.map((l) => l.price));
  if (prices.size !== legs.length) throw new PlanError('Some orders round to the same price. Widen the range or use fewer orders.');
  return legs;
}

/** Ladder legs that would cross the book immediately (take liquidity) at the given best price. */
export function crossingLegs(legs: LadderLeg[], side: 'buy' | 'sell', bestOpposite: number | null): LadderLeg[] {
  if (bestOpposite == null || !(bestOpposite > 0)) return [];
  return legs.filter((l) => (side === 'buy' ? l.price >= bestOpposite : l.price <= bestOpposite));
}

export interface TwapPlan { sliceSizes: number[]; intervalMs: number }

/** Split a size into equal market slices spaced evenly over the duration. */
export function planTwap(input: { totalSize: number; slices: number; durationMinutes: number; quantityDecimals: number; minSize: number }): TwapPlan {
  const { totalSize, slices, durationMinutes, quantityDecimals, minSize } = input;
  if (!(totalSize > 0)) throw new PlanError('Enter a total size');
  if (!Number.isInteger(slices) || slices < 2 || slices > 60) throw new PlanError('Use between 2 and 60 slices');
  if (!(durationMinutes >= 1) || durationMinutes > 240) throw new PlanError('Choose a duration between 1 and 240 minutes');
  const each = floorTo(totalSize / slices, quantityDecimals);
  if (each < minSize || each <= 0) throw new PlanError(`Each slice would be ${each}, below the minimum size of ${minSize}. Use fewer slices.`);
  const sliceSizes = Array.from({ length: slices }, (_, i) => (i === slices - 1 ? floorTo(totalSize - each * (slices - 1), quantityDecimals) : each));
  const intervalMs = Math.max(5_000, Math.round((durationMinutes * 60_000) / slices));
  return { sliceSizes, intervalMs };
}
