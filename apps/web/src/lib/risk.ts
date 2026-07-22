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

/** Warn when mark is within this fraction of distance to liq (default 5%). */
export const LIQ_WARN_THRESHOLD = 0.05;

export function isNearLiquidation(
  mark: number,
  liq: number,
  side: 'long' | 'short',
  threshold = LIQ_WARN_THRESHOLD,
): boolean {
  const d = liqDistancePct(mark, liq, side);
  return d != null && d <= threshold;
}
