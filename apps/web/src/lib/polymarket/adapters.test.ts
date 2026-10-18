import { describe, expect, it } from 'vitest';
import { mapOrderStatus } from './adapters';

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
});
