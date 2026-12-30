import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerpsCredentials, PerpsSession, SecureClient } from '@polymarket/client';
import type { WalletClient } from 'viem';

const mocks = vi.hoisted(() => ({
  createSecureClient: vi.fn(),
  openPerpsSession: vi.fn(),
  setBuilderState: vi.fn(),
  signTypedData: vi.fn(),
}));

vi.mock('@polymarket/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('@polymarket/client')>(),
  createSecureClient: mocks.createSecureClient,
}));

vi.mock('@polymarket/client/viem', () => ({ signerFrom: vi.fn(() => ({ signTypedData: mocks.signTypedData })) }));

vi.mock('@/lib/polymarket/builder-fee', () => ({
  connectPerpsSessionOnce: (session: { connect: () => Promise<void> }) => session.connect(),
  openTaggedSession: (open: (request: object) => Promise<PerpsSession>, request: object) => open(request),
  refreshBuilderApproval: vi.fn(),
  useBuilderFee: { setState: mocks.setBuilderState },
}));

import { closePolymarketSession, openPolymarketSession, renewPolymarketSession, SessionApprovalRequiredError } from './session';
import { clearStoredCredentials, loadSessionCredentials, saveResolvedAccount, saveSessionCredentials } from './credentials';
import { SessionRestoreUnavailableError } from './session';

const SIGNER = '0x1111111111111111111111111111111111111111';
const ACCOUNT = '0x1111111111111111111111111111111111111111';
const PROXY = '0x2222222222222222222222222222222222222222';
const clobApiCredentials = { key: 'clob-key', secret: 'clob-secret', passphrase: 'clob-passphrase' };
const credentials = {
  proxy: PROXY,
  privateKey: `0x${'1'.repeat(64)}`,
  secret: 'test-secret',
  expiresAt: Date.now() + 6 * 24 * 60 * 60 * 1000,
} as unknown as PerpsCredentials;

function installStorage() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', { indexedDB: globalThis.indexedDB, localStorage: storage, dispatchEvent: vi.fn() });
  if (typeof CustomEvent === 'undefined') vi.stubGlobal('CustomEvent', class { constructor(public type: string, public init?: unknown) {} });
}

function makeSession(creds: PerpsCredentials): PerpsSession {
  return {
    credentials: creds,
    connect: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    [Symbol.asyncIterator]: async function* () {},
  } as unknown as PerpsSession;
}

function responseFor(url: string): Response {
  if (url.includes('/v1/info/registered')) return new Response(JSON.stringify({ registered: true }));
  if (url.includes('/v1/account/credentials')) {
    return new Response(JSON.stringify({ address: SIGNER, keys: [{ proxy: PROXY, expiry: credentials.expiresAt, label: 'polyperp-web' }] }));
  }
  return new Response('{}', { status: 404 });
}

let walletClient: WalletClient;

beforeEach(async () => {
  vi.clearAllMocks();
  installStorage();
  walletClient = { account: { address: SIGNER } } as unknown as WalletClient;
  await clearStoredCredentials();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => responseFor(String(input))));
  mocks.createSecureClient.mockResolvedValue({
    account: { signer: SIGNER, wallet: ACCOUNT, walletType: 'EOA' },
    credentials: clobApiCredentials,
    openPerpsSession: mocks.openPerpsSession,
  } as unknown as SecureClient);
});

afterEach(async () => {
  await closePolymarketSession();
  vi.unstubAllGlobals();
});

describe('saved Perps session resume and renewal', () => {
  it('never prepares a signing client or creates a proxy in restore-only mode', async () => {
    const restore = () => openPolymarketSession(walletClient, undefined, () => true, 'restore');
    await expect(restore()).rejects.toMatchObject({ reason: 'missing' });
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    await expect(restore()).rejects.toMatchObject({ reason: 'client' });
    expect(mocks.createSecureClient).not.toHaveBeenCalled();
    expect(mocks.openPerpsSession).not.toHaveBeenCalled();
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(credentials);
  });

  it('stores a newly authorized session before reporting it ready', async () => {
    const newlyCreated = { ...credentials, proxy: '0x3333333333333333333333333333333333333333' } as unknown as PerpsCredentials;
    mocks.openPerpsSession.mockImplementation(async (request: { credentials?: PerpsCredentials }) => {
      if (request.credentials) throw new Error('Expected the first authorization to create a key');
      return makeSession(newlyCreated);
    });

    const session = await openPolymarketSession(walletClient);
    expect(session.credentials.proxy).toBe(newlyCreated.proxy);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(newlyCreated);
    expect((window.localStorage as Storage).getItem('polyperp:perps-credentials')).toBeNull();
  });

  it('routes a CreateProxy HTTP 422 to guided recovery and does not save or revoke credentials', async () => {
    mocks.openPerpsSession.mockRejectedValueOnce(Object.assign(new Error('Request failed'), { status: 422, code: 'proxy_limit_reached' }));

    await expect(openPolymarketSession(walletClient)).rejects.toMatchObject({
      name: 'SessionRegistrationRejectedError',
      venueCode: 'proxy_limit_reached',
    });
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toBeNull();
    expect(mocks.openPerpsSession).toHaveBeenCalledTimes(1);
  });

  it('resumes the same valid credential through ten refresh-like session restores', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    mocks.openPerpsSession.mockImplementation(async (request: { credentials?: PerpsCredentials }) => {
      if (!request.credentials) throw new Error('Unexpected new-session request');
      return makeSession(request.credentials);
    });

    for (let refresh = 0; refresh < 10; refresh += 1) {
      const session = await openPolymarketSession(walletClient);
      expect(session.credentials.proxy).toBe(PROXY);
      await closePolymarketSession();
    }

    expect(mocks.openPerpsSession).toHaveBeenCalledTimes(10);
    expect(mocks.openPerpsSession.mock.calls.every(([request]) => Boolean((request as { credentials?: unknown }).credentials))).toBe(true);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(credentials);
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('reuses encrypted SDK CLOB API credentials after a page-refresh-like client recreation', async () => {
    mocks.openPerpsSession.mockImplementation(async (request: { credentials?: PerpsCredentials }) => {
      return makeSession(request.credentials ?? credentials);
    });

    await openPolymarketSession(walletClient);
    await closePolymarketSession();

    // A reload creates a new wallet client and therefore a new SDK client.
    walletClient = { account: { address: SIGNER } } as unknown as WalletClient;
    await openPolymarketSession(walletClient);

    expect(mocks.createSecureClient).toHaveBeenCalledTimes(2);
    expect(mocks.createSecureClient.mock.calls[0]?.[0]).not.toHaveProperty('credentials');
    expect(mocks.createSecureClient.mock.calls[1]?.[0]).toMatchObject({ credentials: clobApiCredentials });
    expect(mocks.openPerpsSession.mock.calls[1]?.[0]).toEqual({ credentials });
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('requires explicit approval and clears a credential that expires within the 60-second safety window', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    const expiring = { ...credentials, expiresAt: Date.now() + 30_000 } as PerpsCredentials;
    await saveSessionCredentials(SIGNER, ACCOUNT, expiring);

    await expect(openPolymarketSession(walletClient)).rejects.toBeInstanceOf(SessionApprovalRequiredError);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toBeNull();
    expect(mocks.openPerpsSession).not.toHaveBeenCalled();
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('clears a saved Perps key only when the SDK confirms its credential request is unauthorized', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    mocks.openPerpsSession.mockRejectedValueOnce(Object.assign(new Error('Unauthorized'), { status: 401 }));

    await expect(openPolymarketSession(walletClient)).rejects.toBeInstanceOf(SessionApprovalRequiredError);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toBeNull();
    expect(mocks.openPerpsSession).toHaveBeenCalledExactlyOnceWith({ credentials });
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('does not use another Perps account credential after an account switch', async () => {
    const otherAccount = '0x3333333333333333333333333333333333333333';
    const newCredentials = { ...credentials, proxy: otherAccount } as unknown as PerpsCredentials;
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    mocks.createSecureClient.mockResolvedValueOnce({
      account: { signer: SIGNER, wallet: otherAccount, walletType: 'EOA' },
      openPerpsSession: mocks.openPerpsSession,
    } as unknown as SecureClient);
    mocks.openPerpsSession.mockImplementation(async (request: { credentials?: PerpsCredentials }) => {
      expect(request.credentials).toBeUndefined();
      return makeSession(newCredentials);
    });

    await expect(openPolymarketSession(walletClient, otherAccount)).resolves.toMatchObject({ credentials: { proxy: otherAccount } });
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toBeNull();
    expect(await loadSessionCredentials(SIGNER, otherAccount)).toEqual(newCredentials);
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('keeps authorization retryable when SDK resume fails after successful validation', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    mocks.openPerpsSession.mockRejectedValueOnce(new Error('connection reset'));

    await expect(openPolymarketSession(walletClient)).rejects.toBeInstanceOf(SessionRestoreUnavailableError);
    expect(mocks.openPerpsSession).toHaveBeenCalledWith({ credentials });
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(credentials);
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('retries a transient SDK resume failure, then restores the same key without signing', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    mocks.openPerpsSession
      .mockRejectedValueOnce(Object.assign(new Error('upstream unavailable'), { status: 503 }))
      .mockImplementationOnce(async (request: { credentials?: PerpsCredentials }) => makeSession(request.credentials ?? credentials));

    await expect(openPolymarketSession(walletClient)).resolves.toMatchObject({ credentials: { proxy: PROXY } });
    expect(mocks.openPerpsSession).toHaveBeenCalledTimes(2);
    expect(mocks.openPerpsSession.mock.calls.every(([request]) => String((request as { credentials?: PerpsCredentials }).credentials?.proxy) === PROXY)).toBe(true);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(credentials);
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('does not retry permanent client or credential rejection as a transient outage', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    mocks.openPerpsSession.mockRejectedValueOnce(Object.assign(new Error('unprocessable request'), { status: 422 }));

    await expect(openPolymarketSession(walletClient)).rejects.toBeInstanceOf(SessionRestoreUnavailableError);
    expect(mocks.openPerpsSession).toHaveBeenCalledExactlyOnceWith({ credentials });
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(credentials);
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('resumes a saved account credential when the signer-only registration lookup is negative', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/info/registered')) return new Response(JSON.stringify({ registered: false }));
      return responseFor(url);
    });
    vi.stubGlobal('fetch', fetchMock);
    mocks.openPerpsSession.mockImplementation(async (request: { credentials?: PerpsCredentials }) => {
      if (!request.credentials) throw new Error('Unexpected new-session request');
      return makeSession(request.credentials);
    });

    await expect(openPolymarketSession(walletClient)).resolves.toMatchObject({ credentials: { proxy: PROXY } });
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/v1/info/registered'))).toBe(false);
    expect(mocks.openPerpsSession).toHaveBeenCalledWith({ credentials });
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('does not open a new signing flow when encrypted browser storage is unavailable', async () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => null, removeItem: vi.fn() }, dispatchEvent: vi.fn() });
    await expect(openPolymarketSession(walletClient)).rejects.toThrow(/secure trading-session storage is unavailable/i);
    expect(mocks.openPerpsSession).not.toHaveBeenCalled();
    expect(mocks.signTypedData).not.toHaveBeenCalled();
  });

  it('keeps the saved key after bounded SDK resume retries are exhausted during an outage', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    mocks.openPerpsSession.mockRejectedValue(Object.assign(new Error('upstream unavailable'), { status: 503 }));

    await expect(openPolymarketSession(walletClient)).rejects.toBeInstanceOf(SessionRestoreUnavailableError);
    expect(mocks.openPerpsSession).toHaveBeenCalledTimes(3);
    expect(mocks.signTypedData).not.toHaveBeenCalled();
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(credentials);
  });

  it('keeps the last valid credential when an explicit renewal is rejected, then resumes it', async () => {
    saveResolvedAccount(SIGNER, ACCOUNT);
    await saveSessionCredentials(SIGNER, ACCOUNT, credentials);
    mocks.openPerpsSession.mockRejectedValueOnce(new Error('User rejected the request'));

    await expect(renewPolymarketSession(walletClient, ACCOUNT)).rejects.toThrow('User rejected');
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(credentials);

    mocks.openPerpsSession.mockImplementation(async (request: { credentials?: PerpsCredentials }) => {
      if (!request.credentials) throw new Error('Expected the saved session to be reused');
      return makeSession(request.credentials);
    });
    await expect(openPolymarketSession(walletClient)).resolves.toMatchObject({ credentials: { proxy: PROXY } });
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(credentials);
  });

  it('renews an explicitly verified account without checking registration on the signer address', async () => {
    const replacement = { ...credentials, proxy: '0x4444444444444444444444444444444444444444' } as unknown as PerpsCredentials;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/v1/info/registered')) return new Response(JSON.stringify({ registered: false }));
      return responseFor(String(input));
    });
    vi.stubGlobal('fetch', fetchMock);
    mocks.openPerpsSession.mockImplementation(async () => makeSession(replacement));

    await expect(renewPolymarketSession(walletClient, ACCOUNT)).resolves.toMatchObject({ credentials: { proxy: replacement.proxy } });
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/v1/info/registered'))).toBe(false);
    expect(await loadSessionCredentials(SIGNER, ACCOUNT)).toEqual(replacement);
  });
});
