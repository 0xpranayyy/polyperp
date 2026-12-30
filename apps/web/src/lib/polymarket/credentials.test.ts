import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiKeyCreds } from '@polymarket/bindings/clob';
import { clearSessionCredentials, clearStoredCredentials, loadClobApiCredentials, loadCredentialsForSigner, loadResolvedAccount, loadSessionCredentials, saveClobApiCredentials, saveResolvedAccount, saveSessionCredentials } from './credentials';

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
  vi.stubGlobal('window', { indexedDB: globalThis.indexedDB, localStorage: storage, dispatchEvent: vi.fn(), location: { origin: 'https://perpsx.test' } });
  vi.stubGlobal('localStorage', storage);
  return { values, storage };
}

const credentials = (proxy: string, expiresAt = Date.now() + 100_000) => ({
  proxy,
  privateKey: `private-${proxy}`,
  secret: `secret-${proxy}`,
  expiresAt,
}) as never;
const clobCredentials = { key: 'clob-key', secret: 'clob-secret', passphrase: 'clob-passphrase' } as ApiKeyCreds;

beforeEach(async () => {
  installStorage();
  await clearStoredCredentials();
});

afterEach(() => vi.unstubAllGlobals());

describe('encrypted Perps credential storage', () => {
  it('scopes credentials to signer + account and persists only ciphertext outside the app memory', async () => {
    const a = credentials('proxy-a');
    await saveSessionCredentials(SIGNER, ACCOUNT_A, a);
    expect(await loadSessionCredentials(SIGNER.toLowerCase(), ACCOUNT_A.toLowerCase())).toEqual(a);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT_B)).toBeNull();
    expect(await loadSessionCredentials(ACCOUNT_B, ACCOUNT_A)).toBeNull();

    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = window.indexedDB.open('perpsx-secure-session', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = database.transaction('credentials', 'readonly');
    const rows = await new Promise<Array<{ ciphertext: ArrayBuffer }>>((resolve, reject) => {
      const request = tx.objectStore('credentials').getAll();
      request.onsuccess = () => resolve(request.result as Array<{ ciphertext: ArrayBuffer }>);
      request.onerror = () => reject(request.error);
    });
    expect(new TextDecoder().decode(rows[0]!.ciphertext)).not.toContain('secret-proxy-a');
    const keys = database.transaction('keys', 'readonly').objectStore('keys').getAll();
    const storedKey = await new Promise<CryptoKey>((resolve, reject) => {
      keys.onsuccess = () => resolve((keys.result as Array<{ key: CryptoKey }>)[0]!.key);
      keys.onerror = () => reject(keys.error);
    });
    expect(storedKey.extractable).toBe(false);
  });

  it('keeps separate accounts for the same signer and clears only the selected pair', async () => {
    const a = credentials('proxy-a');
    const b = credentials('proxy-b');
    await saveSessionCredentials(SIGNER, ACCOUNT_A, a);
    await saveSessionCredentials(SIGNER, ACCOUNT_B, b);
    await clearSessionCredentials(SIGNER, ACCOUNT_A);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT_A)).toBeNull();
    expect(await loadSessionCredentials(SIGNER, ACCOUNT_B)).toEqual(b);
  });

  it('encrypts and restores SDK CLOB credentials across refresh without mixing accounts', async () => {
    await saveClobApiCredentials(SIGNER, ACCOUNT_A, clobCredentials);
    expect(await loadClobApiCredentials(SIGNER.toLowerCase(), ACCOUNT_A.toLowerCase())).toEqual(clobCredentials);
    expect(await loadClobApiCredentials(SIGNER, ACCOUNT_B)).toBeNull();

    vi.resetModules();
    const reloaded = await import('./credentials');
    expect(await reloaded.loadClobApiCredentials(SIGNER, ACCOUNT_A)).toEqual(clobCredentials);
    await reloaded.clearSessionCredentials(SIGNER, ACCOUNT_A);
    expect(await reloaded.loadClobApiCredentials(SIGNER, ACCOUNT_A)).toEqual(clobCredentials);
    await reloaded.clearAccountCredentials(SIGNER, ACCOUNT_A);
    expect(await reloaded.loadClobApiCredentials(SIGNER, ACCOUNT_A)).toBeNull();
  });

  it('migrates legacy plaintext localStorage credentials to encrypted IndexedDB before returning them', async () => {
    const { storage } = installStorage();
    const oldCredentials = credentials('legacy-proxy');
    saveResolvedAccount(SIGNER, ACCOUNT_A);
    storage.setItem('polyperp:perps-credentials', JSON.stringify({ wallet: SIGNER.toLowerCase(), credentials: oldCredentials }));
    expect(await loadSessionCredentials(SIGNER, ACCOUNT_A)).toEqual(oldCredentials);
    expect(storage.getItem('polyperp:perps-credentials')).toBeNull();
    expect(await loadSessionCredentials(SIGNER, ACCOUNT_A)).toEqual(oldCredentials);
    expect(await loadSessionCredentials(SIGNER, SIGNER)).toBeNull();
  });

  it('uses the saved signer-to-account mapping when migrating a legacy account-keyed credential', async () => {
    const { storage } = installStorage();
    const oldCredentials = credentials('legacy-account-proxy');
    saveResolvedAccount(SIGNER, ACCOUNT_A);
    storage.setItem('polyperp:perps-credentials', JSON.stringify({ wallet: ACCOUNT_A.toLowerCase(), credentials: oldCredentials }));
    expect(await loadSessionCredentials(SIGNER, ACCOUNT_A)).toEqual(oldCredentials);
    expect(storage.getItem('polyperp:perps-credentials')).toBeNull();
  });

  it('retains expired records for explicit renewal handling', async () => {
    const expired = credentials('expired-proxy', Date.now() - 1000);
    await saveSessionCredentials(SIGNER, ACCOUNT_A, expired);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT_A)).toEqual(expired);
  });

  it('preserves account mappings when the user switches between signers', () => {
    const signerB = '0xDDD0000000000000000000000000000000000004';
    saveResolvedAccount(SIGNER, ACCOUNT_A);
    saveResolvedAccount(signerB, ACCOUNT_B);
    expect(loadResolvedAccount(SIGNER)).toBe(ACCOUNT_A.toLowerCase());
    expect(loadResolvedAccount(signerB)).toBe(ACCOUNT_B.toLowerCase());
  });

  it('restores the only credential for a signer after an older mapping is missing', async () => {
    const a = credentials('proxy-a');
    await saveSessionCredentials(SIGNER, ACCOUNT_A, a);
    expect(await loadCredentialsForSigner(SIGNER)).toEqual({ accountWallet: ACCOUNT_A.toLowerCase(), credentials: a });
  });

  it('repairs a stale signer mapping from the only encrypted account credential', async () => {
    const saved = credentials('proxy-after-stale-mapping');
    saveResolvedAccount(SIGNER, ACCOUNT_B);
    await saveSessionCredentials(SIGNER, ACCOUNT_A, saved);

    expect(await loadCredentialsForSigner(SIGNER)).toEqual({ accountWallet: ACCOUNT_A.toLowerCase(), credentials: saved });
    expect(loadResolvedAccount(SIGNER)).toBe(ACCOUNT_A.toLowerCase());
  });

  it('restores credentials after the application module is recreated on a page refresh', async () => {
    const saved = credentials('proxy-after-refresh');
    saveResolvedAccount(SIGNER, ACCOUNT_A);
    await saveSessionCredentials(SIGNER, ACCOUNT_A, saved);

    // A real reload recreates module memory while IndexedDB and localStorage persist.
    vi.resetModules();
    const reloaded = await import('./credentials');
    expect(reloaded.loadResolvedAccount(SIGNER)).toBe(ACCOUNT_A.toLowerCase());
    expect(await reloaded.loadCredentialsForSigner(SIGNER)).toEqual({
      accountWallet: ACCOUNT_A.toLowerCase(),
      credentials: saved,
    });
  });

  it('does not choose an arbitrary credential when a signer has multiple account sessions', async () => {
    await saveSessionCredentials(SIGNER, ACCOUNT_A, credentials('proxy-a'));
    await saveSessionCredentials(SIGNER, ACCOUNT_B, credentials('proxy-b'));
    expect(await loadCredentialsForSigner(SIGNER)).toBeNull();
    saveResolvedAccount(SIGNER, ACCOUNT_A);
    expect((await loadCredentialsForSigner(SIGNER))?.credentials.proxy).toBe('proxy-a');
  });
});
