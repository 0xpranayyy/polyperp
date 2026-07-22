import { nanoid } from 'nanoid';
import {
  calcInitialMargin,
  calcLiquidationPrice,
  calcUnrealizedPnl,
  calcMarginRatio,
  calcCrossMarginAvailable,
  TRADING_FEE_RATE,
  LIQUIDATION_PENALTY_RATE,
  INSURANCE_FUND_CONTRIBUTION_RATE,
  type Market,
  type Position,
  type Wallet,
  type Order,
  type PlaceOrderRequest,
  type MarginMode,
} from '@polyperp/shared';
import type { PersistedStore } from '../../db/persistence';

export class RiskEngine {
  validateOrder(
    store: PersistedStore,
    userId: string,
    req: PlaceOrderRequest,
    market: Market,
  ): { ok: true; marginRequired: number } | { ok: false; error: string } {
    if (req.size < market.minOrderSize) {
      return { ok: false, error: `Min order size is ${market.minOrderSize}` };
    }
    if (req.leverage < 1 || req.leverage > market.maxLeverage) {
      return { ok: false, error: `Leverage must be 1-${market.maxLeverage}x` };
    }

    const price = req.type === 'limit' && req.price
      ? req.price
      : market.markPrice;

    const notional = price * req.size;
    const marginRequired = calcInitialMargin(notional, req.leverage);
    const wallet = store.wallets.find((w) => w.userId === userId);
    if (!wallet) return { ok: false, error: 'Wallet not found' };

    if (req.reduceOnly) {
      const pos = store.positions.find(
        (p) => p.userId === userId && p.marketId === req.marketId &&
          ((req.side === 'sell' && p.side === 'long') || (req.side === 'buy' && p.side === 'short')),
      );
      if (!pos || req.size > pos.size) {
        return { ok: false, error: 'Reduce-only: no opposing position or size too large' };
      }
      return { ok: true, marginRequired: 0 };
    }

    const available = this.getAvailableMargin(store, userId, req.marginMode);
    if (marginRequired > available) {
      return { ok: false, error: `Insufficient margin: need $${marginRequired.toFixed(2)}, have $${available.toFixed(2)}` };
    }

    return { ok: true, marginRequired };
  }

  getAvailableMargin(store: PersistedStore, userId: string, mode: MarginMode): number {
    const wallet = store.wallets.find((w) => w.userId === userId);
    if (!wallet) return 0;

    if (mode === 'isolated') {
      return wallet.availableBalance;
    }

    const positions = store.positions.filter((p) => p.userId === userId && p.marginMode === 'cross');
    const totalUpnl = positions.reduce((s, p) => {
      const m = store.markets.find((mk) => mk.id === p.marketId);
      if (!m) return s;
      return s + calcUnrealizedPnl(p.side, p.entryPrice, m.markPrice, p.size);
    }, 0);

    return calcCrossMarginAvailable(wallet.balancePusd, wallet.marginUsed, totalUpnl);
  }

  lockMargin(wallet: Wallet, amount: number, mode: MarginMode): void {
    wallet.availableBalance -= amount;
    wallet.marginUsed += amount;
    if (mode === 'isolated') wallet.isolatedMargin += amount;
  }

  releaseMargin(wallet: Wallet, amount: number, mode: MarginMode): void {
    wallet.availableBalance += amount;
    wallet.marginUsed -= amount;
    if (mode === 'isolated') wallet.isolatedMargin -= amount;
  }

  enrichPosition(position: Position, market: Market): Position {
    const unrealizedPnl = calcUnrealizedPnl(position.side, position.entryPrice, market.markPrice, position.size);
    return {
      ...position,
      markPrice: market.markPrice,
      unrealizedPnl,
      liquidationPrice: calcLiquidationPrice(position.side, position.entryPrice, position.leverage, market.maintenanceMarginPct),
    };
  }

  isLiquidatable(position: Position, market: Market): boolean {
    const notional = position.size * market.markPrice;
    const upnl = calcUnrealizedPnl(position.side, position.entryPrice, market.markPrice, position.size);
    const { isLiquidatable } = calcMarginRatio(position.margin, upnl, notional, market.maintenanceMarginPct);
    return isLiquidatable;
  }

  calcTradingFee(notional: number, isMaker: boolean): number {
    const rate = isMaker ? TRADING_FEE_RATE * 0.5 : TRADING_FEE_RATE;
    return notional * rate;
  }

  calcLiquidationPenalty(notional: number): number {
    return notional * LIQUIDATION_PENALTY_RATE;
  }

  calcInsuranceContribution(fee: number): number {
    return fee * INSURANCE_FUND_CONTRIBUTION_RATE;
  }
}

export const riskEngine = new RiskEngine();
