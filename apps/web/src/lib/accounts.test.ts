import { beforeEach, describe, expect, it } from 'vitest';

// accounts.ts reads window.localStorage; give the node test env a minimal one.
const store = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  },
});

const { displayNameFor, getAccountLabel, setAccountLabel } = await import('./accounts');
const ADDR = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';

beforeEach(() => store.clear());

describe('display names stored as account labels', () => {
  it('falls back to the short address when nothing is saved', () => {
    expect(getAccountLabel(ADDR)).toBeNull();
    expect(displayNameFor(ADDR)).toBe('0xAbCd…Ef01');
  });

  it('persists a chosen name, case-insensitively by address', () => {
    setAccountLabel(ADDR, 'Desk one');
    expect(getAccountLabel(ADDR.toLowerCase())).toBe('Desk one');
    expect(displayNameFor(ADDR)).toBe('Desk one');
  });

  it('treats the default short-address label as "not set"', () => {
    setAccountLabel(ADDR, '0xabcd…ef01');
    expect(getAccountLabel(ADDR)).toBeNull();
  });
});
