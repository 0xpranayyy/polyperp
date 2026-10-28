/** Distance from mark to liquidation as a fraction of mark (0–1+). Null if unknown. */
export function liqDistancePct(mark: number, liq: number, side: 'long' | 'short'): number | null {
  if (!(mark > 0) || !(liq > 0)) return null;
  if (side === 'long') {
    if (liq >= mark) return null;
    return (mark - liq) / mark;
  }
  if (liq <= mark) return null;
  return (liq - mark) / mark;
}

/** Warn only when mark is within 2% of the liquidation price. */
export const LIQ_WARN_THRESHOLD = 0.02;

export function isNearLiquidation(
  mark: number,
  liq: number,
  side: 'long' | 'short',
  threshold = LIQ_WARN_THRESHOLD,
): boolean {
  const d = liqDistancePct(mark, liq, side);
  return d != null && d <= threshold;
}
