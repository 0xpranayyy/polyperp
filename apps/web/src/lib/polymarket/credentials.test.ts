import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSessionCredentials, loadSessionCredentials, saveSessionCredentials } from './credentials';

const SIGNER = '0xAAA0000000000000000000000000000000000001';
const ACCOUNT_A = '0xBBB0000000000000000000000000000000000002';
const ACCOUNT_B = '0xCCC0000000000000000000000000000000000003';

function installStorage() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', storage);
  return { values, storage };
}

const credentials = (proxy: string, expiresAt = Date.now() + 100_000) => ({
  proxy,
  secret: `secret-${proxy}`,
  expiresAt,
}) as never;

afterEach(() => vi.unstubAllGlobals());

describe('Perps credentials storage', () => {
  it('scopes a credential to both signer and Polymarket account', () => {
    installStorage();
    const a = credentials('proxy-a');
    saveSessionCredentials(SIGNER, ACCOUNT_A, a);
    expect(loadSessionCredentials(SIGNER.toLowerCase(), ACCOUNT_A.toLowerCase())).toEqual(a);
    expect(loadSessionCredentials(SIGNER, ACCOUNT_B)).toBeNull();
    expect(loadSessionCredentials(ACCOUNT_B, ACCOUNT_A)).toBeNull();
  });

  it('keeps separate accounts for the same signer and clears only the selected pair', () => {
    installStorage();
    const a = credentials('proxy-a');
    const b = credentials('proxy-b');
    saveSessionCredentials(SIGNER, ACCOUNT_A, a);
    saveSessionCredentials(SIGNER, ACCOUNT_B, b);
    clearSessionCredentials(SIGNER, ACCOUNT_A);
    expect(loadSessionCredentials(SIGNER, ACCOUNT_A)).toBeNull();
    expect(loadSessionCredentials(SIGNER, ACCOUNT_B)).toEqual(b);
  });

  it('reads legacy single-wallet credentials so a valid session can be migrated on resume', () => {
    const { storage } = installStorage();
    const oldCredentials = credentials('legacy-proxy');
    storage.setItem('polyperp:perps-credentials', JSON.stringify({ wallet: SIGNER.toLowerCase(), credentials: oldCredentials }));
    expect(loadSessionCredentials(SIGNER, ACCOUNT_A)).toEqual(oldCredentials);
    saveSessionCredentials(SIGNER, ACCOUNT_A, oldCredentials);
    expect(loadSessionCredentials(SIGNER, ACCOUNT_A)).toEqual(oldCredentials);
  });

  it('retains expired records for explicit renewal handling', () => {
    installStorage();
    const expired = credentials('expired-proxy', Date.now() - 1000);
    saveSessionCredentials(SIGNER, ACCOUNT_A, expired);
    expect(loadSessionCredentials(SIGNER, ACCOUNT_A)).toEqual(expired);
  });
});
