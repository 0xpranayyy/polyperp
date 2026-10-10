import { calcLiquidationPrice } from '@polyperp/shared';

/**
 * Risk-based position sizing: how big a position is when the loss at the stop
 * equals a chosen amount. Pure; the order ticket applies the result.
 */
export interface RiskSizeInput {
  side: 'buy' | 'sell';
  entry: number;
  stop: number;
  riskUsd: number;
  leverage: number;
  quantityDecimals: number;
  minOrderSize?: number;
  /** Per-market maintenance margin rate (`0.5 / maxLeverage` on Polymarket Perps). */
  maintenanceMarginPct: number;
  /** Margin the account can commit, if known. */
  available?: number;
}

export interface RiskSizeResult {
  size: number;
  notional: number;
  margin: number;
  /** Loss if the stop fills exactly at the stop price, before fees and slippage. */
  lossAtStop: number;
  stopDistancePct: number;
  /** Rough isolated-margin liquidation price at this leverage. */
  estLiquidation: number;
  warnings: string[];
}

export class RiskSizeError extends Error {}

/**
 * Isolated-margin liquidation estimate, the same formula the order ticket shows.
 * Approximate; the venue's figure after the order fills is authoritative.
 */
export function estimateLiquidation(side: 'buy' | 'sell', entry: number, leverage: number, mmr: number): number {
  return calcLiquidationPrice(side === 'buy' ? 'long' : 'short', entry, leverage, mmr);
}

export function riskSize(input: RiskSizeInput): RiskSizeResult {
  const { side, entry, stop, riskUsd, leverage, quantityDecimals } = input;
  if (!(entry > 0)) throw new RiskSizeError('Enter an entry price');
  if (!(stop > 0)) throw new RiskSizeError('Enter a stop price');
  if (!(riskUsd > 0)) throw new RiskSizeError('Enter the amount you are willing to lose');
  if (!(leverage >= 1)) throw new RiskSizeError('Leverage must be at least 1×');
  if (side === 'buy' && stop >= entry) throw new RiskSizeError('For a long, the stop must be below the entry');
  if (side === 'sell' && stop <= entry) throw new RiskSizeError('For a short, the stop must be above the entry');

  const perUnitLoss = Math.abs(entry - stop);
  const f = 10 ** quantityDecimals;
  // Round down so the loss at the stop never exceeds the chosen risk.
  const size = Math.floor((riskUsd / perUnitLoss) * f + 1e-9) / f;
  if (!(size > 0)) throw new RiskSizeError('The risk is too small for this stop distance');
  if (input.minOrderSize && size < input.minOrderSize) {
    throw new RiskSizeError(`That is ${size}, below the market minimum of ${input.minOrderSize}. Risk more or move the stop closer.`);
  }

  const notional = size * entry;
  const margin = notional / leverage;
  const estLiquidation = estimateLiquidation(side, entry, leverage, input.maintenanceMarginPct);
  const warnings: string[] = [];
  const liqBeforeStop = side === 'buy' ? estLiquidation >= stop : estLiquidation <= stop;
  if (liqBeforeStop) warnings.push('At this leverage the position would be liquidated before the stop. Lower the leverage.');
  if (input.available != null && margin > input.available) warnings.push('Margin needed is more than your available balance.');

  return {
    size,
    notional,
    margin,
    lossAtStop: size * perUnitLoss,
    stopDistancePct: (perUnitLoss / entry) * 100,
    estLiquidation,
    warnings,
  };
}
