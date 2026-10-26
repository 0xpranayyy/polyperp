import { describe, expect, it } from 'vitest';
import type { PerpsPortfolio } from '@polymarket/client';
import { mapOrderStatus, portfolioToWallet } from './adapters';

describe('mapOrderStatus', () => {
  it('preserves future exchange statuses instead of mislabeling them as canceled', () => {
    expect(mapOrderStatus('new_exchange_state', 0, 1)).toBe('unknown');
  });

  it('keeps partial fills visible when the exchange adds a status', () => {
    expect(mapOrderStatus('new_exchange_state', 0.25, 1)).toBe('partial');
  });

  it('continues to map known terminal venue states', () => {
    expect(mapOrderStatus('instrument_settled', 0, 1)).toBe('settled');
  });

  it('maps documented Perps terminal outcomes and preserves partial execution', () => {
    expect(mapOrderStatus('sweep_cap_exceeded', 0.25, 1)).toBe('partial');
    expect(mapOrderStatus('sweep_cap_exceeded', 0, 1)).toBe('cancelled');
    expect(mapOrderStatus('below_min_notional', 0, 1)).toBe('rejected');
    expect(mapOrderStatus('insufficient_margin_at_fill', 0.25, 1)).toBe('partial');
  });

  it('does not infer the final outcome from order_already_terminal', () => {
    expect(mapOrderStatus('order_already_terminal', 0, 1)).toBe('unknown');
  });
});

describe('portfolioToWallet position value', () => {
  const portfolio = (totalPositionValue: string | null) => ({
    positions: [],
    margin: {
      totalAccountValue: '100',
      totalInitialMargin: '0',
      totalMaintenanceMargin: '0',
      totalPositionValue,
    },
    withdrawable: '100',
  }) as unknown as PerpsPortfolio;

  it('preserves a venue-reported zero position value', () => {
    expect(portfolioToWallet(portfolio('0')).positionValue).toBe(0);
  });

  it('leaves an unavailable aggregate unset instead of turning it into zero', () => {
    expect(portfolioToWallet(portfolio(null)).positionValue).toBeUndefined();
  });
});
