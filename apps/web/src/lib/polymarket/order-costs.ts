import type { Market } from '@polyperp/shared';

type FeeSchedule = {
  category: string;
  takerFeeRate: string;
  makerFeeRate: string;
  tiers: { takerFeeRate: string; makerFeeRate: string }[];
};

/** Conservative estimate until the account's volume tier and liquidity role are known. */
export function estimateOrderCosts(
  market: Pick<Market, 'venueCategory' | 'feeOverride'>,
  notional: number,
  builderRate: number,
  schedule: readonly FeeSchedule[],
  now = Date.now(),
) {
  const override = market.feeOverride;
  const activeOverride = override && override.startTime <= now
    && (override.endTime == null || now < override.endTime);
  const entry = schedule.find((s) => s.category === market.venueCategory);
  const rates = activeOverride ? override.tiers : entry ? [entry, ...entry.tiers] : [];
  const possibleRates = rates.flatMap((r) => [Number(r.takerFeeRate), Number(r.makerFeeRate)]).filter(Number.isFinite);
  if (!possibleRates.length || !Number.isFinite(notional) || notional < 0
    || !Number.isFinite(builderRate) || builderRate < 0) return null;
  const platformRate = Math.max(0, ...possibleRates);
  const platformFee = notional * platformRate;
  const builderFee = notional * builderRate;
  return { platformRate, platformFee, builderFee, total: platformFee + builderFee };
}

export function isStaleTicker(timestamp: number | undefined, now = Date.now()): boolean {
  return timestamp == null || !Number.isFinite(timestamp) || timestamp > now + 30_000 || now - timestamp > 60_000;
}
