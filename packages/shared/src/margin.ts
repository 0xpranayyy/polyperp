import type { MarginMode, PositionSide } from './types';

export function calcInitialMargin(notional: number, leverage: number): number {
  return notional / leverage;
}

export function calcLiquidationPrice(
  side: PositionSide,
  entryPrice: number,
  leverage: number,
  maintenanceMarginPct: number,
): number {
  const mmr = maintenanceMarginPct;
  if (side === 'long') {
    return entryPrice * (1 - 1 / leverage + mmr);
  }
  return entryPrice * (1 + 1 / leverage - mmr);
}

export function calcUnrealizedPnl(
  side: PositionSide,
  entryPrice: number,
  markPrice: number,
  size: number,
): number {
  const diff = markPrice - entryPrice;
  return side === 'long' ? diff * size : -diff * size;
}

export function calcMarginRatio(
  margin: number,
  unrealizedPnl: number,
  notional: number,
  maintenanceMarginPct: number,
): { ratio: number; equity: number; maintenanceRequired: number; isLiquidatable: boolean } {
  const equity = margin + unrealizedPnl;
  const maintenanceRequired = notional * maintenanceMarginPct;
  const ratio = notional > 0 ? equity / notional : 0;
  return {
    ratio,
    equity,
    maintenanceRequired,
    isLiquidatable: equity < maintenanceRequired,
  };
}

export function calcCrossMarginAvailable(
  balance: number,
  marginUsed: number,
  totalUnrealizedPnl: number,
): number {
  return Math.max(0, balance + totalUnrealizedPnl - marginUsed);
}

export function calcMaxSize(
  availableBalance: number,
  price: number,
  leverage: number,
  marginMode: MarginMode,
): number {
  if (price <= 0 || leverage <= 0) return 0;
  const notional = availableBalance * leverage;
  return notional / price;
}
