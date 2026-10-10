import { describe, expect, it } from 'vitest';
import { directionFor, isTriggered, newAlert } from './price-alerts';

describe('price alerts', () => {
  it('infers the direction from the current mark', () => {
    expect(directionFor(90_000, 82_000)).toBe('above');
    expect(directionFor(75_000, 82_000)).toBe('below');
  });

  it('fires once the mark crosses, and only once', () => {
    const up = newAlert('6', 'BTC-USD', 90_000, 82_000);
    expect(isTriggered(up, 89_999)).toBe(false);
    expect(isTriggered(up, 90_000)).toBe(true);
    expect(isTriggered({ ...up, triggeredAt: 1 }, 95_000)).toBe(false);
    const down = newAlert('6', 'BTC-USD', 75_000, 82_000);
    expect(isTriggered(down, 75_001)).toBe(false);
    expect(isTriggered(down, 74_000)).toBe(true);
  });

  it('refuses alerts without a price or a live mark', () => {
    expect(() => newAlert('6', 'BTC-USD', 0, 82_000)).toThrow();
    expect(() => newAlert('6', 'BTC-USD', 90_000, 0)).toThrow();
  });
});
