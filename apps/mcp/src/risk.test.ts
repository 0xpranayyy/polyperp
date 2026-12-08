import { DEFAULT_BUILDER_STATUS_URL } from './builder.js';
import { describe, expect, it } from 'vitest';
import type { Market, Position } from '@polyperp/shared';
import { DEFAULT_CONFIG, parseConfig, type RiskConfig } from './config.js';
import { NOT_HALTED, type HaltState } from './halt.js';
import { ToolError } from './errors.js';
import {
  assertDailyLossLimit,
  assertLeverageWithinConfig,
  assertMarketAllowed,
  assertNotHalted,
  assertOpenNotional,
  assertOrderNotional,
  dailyNet,
  enforceOrderLimits,
  openNotionalUsd,
  type DailyPnl,
} from './risk.js';

const config: RiskConfig = {
  maxNotionalPerOrder: 100,
  maxLeverage: 3,
  maxOpenNotional: 250,
  dailyLossLimit: 50,
  allowedMarkets: null,
  previewTtlMs: 20_000,
  builderStatusUrl: DEFAULT_BUILDER_STATUS_URL,
};

const market = { id: 'btc-usd', symbol: 'BTC-USD' } as Pick<Market, 'id' | 'symbol'>;
const flatPnl: DailyPnl = { since: '2026-12-08T00:00:00.000Z', realizedUsd: 0, feesUsd: 0, fundingUsd: 0, netUsd: 0 };
const halted: HaltState = { halted: true, reason: 'manual stop', at: '2026-12-08T10:00:00.000Z' };

function reason(run: () => void): ToolError {
  try {
    run();
  } catch (error) {
    if (error instanceof ToolError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('config', () => {
  it('rejects a config with a missing limit rather than filling in a permissive default', () => {
    const error = reason(() => parseConfig({ maxLeverage: 3, maxOpenNotional: 250, dailyLossLimit: 50 }));
    expect(error.code).toBe('config_invalid');
    expect(error.message).toContain('maxNotionalPerOrder');
  });

  it('rejects zero and negative limits', () => {
    expect(() => parseConfig({ ...config, maxNotionalPerOrder: 0 })).toThrow(/greater than 0/);
    expect(() => parseConfig({ ...config, dailyLossLimit: -1 })).toThrow(/greater than 0/);
  });

  it('rejects unknown keys so a typo cannot silently disable a limit', () => {
    expect(() => parseConfig({ ...config, maxNotionalPerOder: 1_000_000 })).toThrow();
  });

  it('defaults the preview TTL and holds it inside 3-60s', () => {
    const { maxNotionalPerOrder, maxLeverage, maxOpenNotional, dailyLossLimit } = config;
    expect(parseConfig({ maxNotionalPerOrder, maxLeverage, maxOpenNotional, dailyLossLimit }).previewTtlMs).toBe(45_000);
    expect(() => parseConfig({ ...config, previewTtlMs: 1_000 })).toThrow();
    expect(() => parseConfig({ ...config, previewTtlMs: 120_000 })).toThrow();
  });

  it('ships conservative starting limits', () => {
    expect(DEFAULT_CONFIG.maxLeverage).toBeLessThanOrEqual(3);
    expect(DEFAULT_CONFIG.maxNotionalPerOrder).toBeLessThanOrEqual(100);
  });
});

describe('halt flag', () => {
  it('blocks risk-increasing orders and names the reason', () => {
    const error = reason(() => assertNotHalted(halted, { reduceOnly: false }));
    expect(error.code).toBe('trading_halted');
    expect(error.message).toContain('manual stop');
  });

  it('never blocks an exit', () => {
    expect(() => assertNotHalted(halted, { reduceOnly: true })).not.toThrow();
  });

  it('allows trading when nothing is halted', () => {
    expect(() => assertNotHalted(NOT_HALTED, { reduceOnly: false })).not.toThrow();
  });
});

describe('allowed markets', () => {
  it('permits every market when the list is absent', () => {
    expect(() => assertMarketAllowed(config, market)).not.toThrow();
  });

  it('matches on symbol or id, case-insensitively', () => {
    expect(() => assertMarketAllowed({ ...config, allowedMarkets: ['btc-usd'] }, market)).not.toThrow();
    expect(() => assertMarketAllowed({ ...config, allowedMarkets: ['BTC-USD'] }, market)).not.toThrow();
  });

  it('refuses a market outside the list and lists what is allowed', () => {
    const error = reason(() => assertMarketAllowed({ ...config, allowedMarkets: ['ETH-USD'] }, market));
    expect(error.code).toBe('market_not_allowed');
    expect(error.message).toContain('ETH-USD');
  });

  it('treats an empty list as blocking everything', () => {
    const error = reason(() => assertMarketAllowed({ ...config, allowedMarkets: [] }, market));
    expect(error.code).toBe('market_not_allowed');
    expect(error.message).toContain('every market is blocked');
  });
});

describe('leverage limit', () => {
  it('allows leverage at the cap', () => {
    expect(() => assertLeverageWithinConfig(config, 3)).not.toThrow();
  });

  it('refuses above the cap with both numbers', () => {
    const error = reason(() => assertLeverageWithinConfig(config, 10));
    expect(error.code).toBe('risk_limit');
    expect(error.message).toContain('10x');
    expect(error.message).toContain('3x');
    expect(error.data).toMatchObject({ limit: 'maxLeverage', configured: 3, requested: 10 });
  });
});

describe('per-order notional limit', () => {
  it('allows notional at the cap', () => {
    expect(() => assertOrderNotional(config, 100, { symbol: 'BTC-USD' })).not.toThrow();
  });

  it('refuses above the cap with the actual notional', () => {
    const error = reason(() => assertOrderNotional(config, 250.5, { symbol: 'BTC-USD' }));
    expect(error.code).toBe('risk_limit');
    expect(error.message).toContain('$250.5');
    expect(error.message).toContain('$100');
    expect(error.data).toMatchObject({ configured: 100, requested: 250.5 });
  });
});

describe('open notional limit', () => {
  it('counts what is already open', () => {
    expect(() => assertOpenNotional(config, { currentUsd: 200, addedUsd: 50, reduceOnly: false })).not.toThrow();
    const error = reason(() => assertOpenNotional(config, { currentUsd: 200, addedUsd: 51, reduceOnly: false }));
    expect(error.code).toBe('risk_limit');
    expect(error.data).toMatchObject({ currentOpenNotional: 200, orderNotional: 51, projectedOpenNotional: 251 });
  });

  it('does not apply to a reduce-only order', () => {
    expect(() => assertOpenNotional(config, { currentUsd: 10_000, addedUsd: 10_000, reduceOnly: true })).not.toThrow();
  });

  it('sums position value across markets', () => {
    const positions = [
      { size: 1, markPrice: 100, positionValue: 100 },
      { size: 2, markPrice: 50 },
    ] as Position[];
    expect(openNotionalUsd(positions)).toBe(200);
  });
});

describe('daily loss limit', () => {
  const loser: DailyPnl = { since: flatPnl.since, realizedUsd: -40, feesUsd: 10, fundingUsd: -5, netUsd: dailyNet({ realizedUsd: -40, feesUsd: 10, fundingUsd: -5 }) };

  it('nets realised PnL, fees and funding', () => {
    expect(loser.netUsd).toBe(-55);
  });

  it('refuses risk-increasing orders at or past the limit', () => {
    const error = reason(() => assertDailyLossLimit(config, loser, { reduceOnly: false }));
    expect(error.code).toBe('risk_limit');
    expect(error.message).toContain('$55');
    expect(error.message).toContain('$50');
    expect(error.data).toMatchObject({ limit: 'dailyLossLimit', lossUsd: 55 });
  });

  it('refuses exactly at the limit, not only past it', () => {
    const exact: DailyPnl = { ...flatPnl, realizedUsd: -50, netUsd: -50 };
    expect(() => assertDailyLossLimit(config, exact, { reduceOnly: false })).toThrow(ToolError);
  });

  it('always lets a position be exited', () => {
    expect(() => assertDailyLossLimit(config, loser, { reduceOnly: true })).not.toThrow();
  });

  it('ignores a profitable day', () => {
    expect(() => assertDailyLossLimit(config, { ...flatPnl, realizedUsd: 500, netUsd: 500 }, { reduceOnly: false })).not.toThrow();
  });
});

describe('enforceOrderLimits', () => {
  const base = {
    config,
    halt: NOT_HALTED,
    market,
    leverage: 2,
    notionalUsd: 50,
    currentOpenNotionalUsd: 0,
    dailyPnl: flatPnl,
    reduceOnly: false,
  };

  it('passes an order inside every limit', () => {
    expect(() => enforceOrderLimits(base)).not.toThrow();
  });

  it('reports the halt before anything else, so a halted server leaks no other state', () => {
    const error = reason(() => enforceOrderLimits({ ...base, halt: halted, leverage: 99, notionalUsd: 1e9 }));
    expect(error.code).toBe('trading_halted');
  });

  it('refuses on leverage before notional', () => {
    const error = reason(() => enforceOrderLimits({ ...base, leverage: 99, notionalUsd: 1e9 }));
    expect(error.data).toMatchObject({ limit: 'maxLeverage' });
  });

  it('lets a reduce-only order through a halt, a loss limit and a full book', () => {
    expect(() =>
      enforceOrderLimits({
        ...base,
        halt: halted,
        reduceOnly: true,
        currentOpenNotionalUsd: 10_000,
        dailyPnl: { ...flatPnl, realizedUsd: -5_000, netUsd: -5_000 },
      }),
    ).not.toThrow();
  });

  it('still applies per-order notional and leverage to a reduce-only order', () => {
    expect(reason(() => enforceOrderLimits({ ...base, reduceOnly: true, notionalUsd: 1e6 })).data).toMatchObject({
      limit: 'maxNotionalPerOrder',
    });
    expect(reason(() => enforceOrderLimits({ ...base, reduceOnly: true, leverage: 50 })).data).toMatchObject({
      limit: 'maxLeverage',
    });
  });
});
