import type { AssetClass, Position } from '@polyperp/shared';

/**
 * Portfolio stress test: move prices by a percentage and see each position's
 * PnL change and whether it would reach its liquidation price. Uses the
 * venue-reported liquidation price per position. For cross-margin positions
 * that price moves with account equity, so treat their result as indicative.
 */
export interface ShockRow {
  id: string;
  marketId: string;
  symbol: string;
  side: 'long' | 'short';
  marginMode: 'isolated' | 'cross';
  mark: number;
  markAfter: number;
  liquidationPrice: number | null;
  /** Price move (in %) that reaches liquidation; negative means a fall. */
  moveToLiquidationPct: number | null;
  pnlChange: number;
  liquidated: boolean;
}

export interface ShockResult { rows: ShockRow[]; pnlChange: number; liquidated: number; atRisk: number }

export function moveToLiquidation(p: Pick<Position, 'markPrice' | 'liquidationPrice'>): number | null {
  if (!(p.liquidationPrice > 0) || !(p.markPrice > 0)) return null;
  return ((p.liquidationPrice - p.markPrice) / p.markPrice) * 100;
}

export function shockPositions(
  positions: Position[],
  shockPct: number,
  applies: (p: Position) => boolean = () => true,
): ShockResult {
  const rows = positions.filter((p) => p.size > 0).map((p): ShockRow => {
    const shock = applies(p) ? shockPct : 0;
    const markAfter = p.markPrice * (1 + shock / 100);
    const dir = p.side === 'long' ? 1 : -1;
    const liq = p.liquidationPrice > 0 ? p.liquidationPrice : null;
    const liquidated = liq != null && (p.side === 'long' ? markAfter <= liq : markAfter >= liq);
    return {
      id: p.id, marketId: p.marketId, symbol: p.symbol, side: p.side, marginMode: p.marginMode,
      mark: p.markPrice, markAfter, liquidationPrice: liq,
      moveToLiquidationPct: moveToLiquidation(p),
      pnlChange: dir * p.size * (markAfter - p.markPrice) || 0,
      liquidated,
    };
  });
  const atRisk = rows.filter((r) => r.moveToLiquidationPct != null && Math.abs(r.moveToLiquidationPct) < 10).length;
  return { rows, pnlChange: rows.reduce((s, r) => s + r.pnlChange, 0), liquidated: rows.filter((r) => r.liquidated).length, atRisk };
}

export const assetClassFilter = (cls: AssetClass | 'all', classOf: (marketId: string) => AssetClass | undefined) =>
  (p: Position) => cls === 'all' || classOf(p.marketId) === cls;
