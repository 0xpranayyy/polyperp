import { describe, expect, it } from 'vitest';
import { signedUsd, timeAgo, usd } from './format-account';

describe('usd / signedUsd', () => {
  it('formats with two decimals and a true minus sign', () => {
    expect(usd(1234.5)).toBe('$1,234.50');
    expect(signedUsd(12.345)).toBe('+$12.35');
    expect(signedUsd(-12.34)).toBe('−$12.34');
    expect(signedUsd(0)).toBe('+$0.00');
  });

  it('renders unknown values as a dash instead of zero', () => {
    expect(usd(undefined)).toBe('—');
    expect(signedUsd(Number.NaN)).toBe('—');
  });
});

describe('timeAgo', () => {
  const now = Date.UTC(2026, 9, 9, 12);
  it('buckets recent times', () => {
    expect(timeAgo(now - 10_000, now)).toBe('just now');
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5m ago');
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe('3h ago');
    expect(timeAgo(now - 2 * 86_400_000, now)).toBe('2d ago');
  });

  it('falls back to a date after a week and tolerates junk', () => {
    expect(timeAgo(now - 10 * 86_400_000, now)).toMatch(/\d/);
    expect(timeAgo('not a date', now)).toBe('');
  });
});
