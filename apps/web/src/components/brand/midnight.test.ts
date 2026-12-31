import { expect, it } from 'vitest';
import { midnightState } from './midnight-state';

it('uses local calendar boundaries and retires on January 3', () => {
  expect(midnightState(new Date(2026, 11, 23, 23, 59, 59))).toBeNull();
  expect(midnightState(new Date(2026, 11, 31, 12, 0, 0))).toBe('12:00:00');
  expect(midnightState(new Date(2026, 11, 31, 23, 59, 59, 999))).toBe('00:00:01');
  expect(midnightState(new Date(2027, 0, 1))).toBe('Happy New Year');
  expect(midnightState(new Date(2027, 0, 3))).toBeNull();
});
