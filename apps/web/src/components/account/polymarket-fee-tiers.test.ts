import { describe, expect, it } from 'vitest';
import { currentFeeTierIndex } from './polymarket-fee-tiers';

describe('currentFeeTierIndex', () => {
  it('accepts valid tier indices', () => {
    expect(currentFeeTierIndex(0, 7)).toBe(0);
    expect(currentFeeTierIndex(6, 7)).toBe(6);
  });

  it('does not turn invalid tier data into the highest tier', () => {
    expect(currentFeeTierIndex(undefined, 7)).toBe(-1);
    expect(currentFeeTierIndex(-1, 7)).toBe(-1);
    expect(currentFeeTierIndex(7, 7)).toBe(-1);
    expect(currentFeeTierIndex(1.5, 7)).toBe(-1);
    expect(currentFeeTierIndex(0, 0)).toBe(-1);
  });
});
