'use client';

import {
  createPublicClient,
  type PerpsCredentials,
  type PerpsSession,
  type SecureClient,
} from '@polymarket/client';
import { signerFrom } from '@polymarket/client/viem';
import type { WalletClient } from 'viem';
import type { PerpsSessionEvent } from '@polymarket/bindings/subscriptions';
import { clearResolvedAccount, clearStoredCredentials, loadResolvedAccount, loadStoredCredentials, saveResolvedAccount, saveStoredCredentials } from '@/lib/polymarket/credentials';
import { ensureFundingSession, getFundingClient, walletSetupAvailable } from '@/lib/polymarket/funding-client';
import { expiredLabelled, isProxyLimitError, SESSION_LABEL, slotsToFree, toSessionKeys, type TradingSessionKey } from '@/lib/polymarket/session-keys';
import { pushToast } from '@/lib/toast-store';
import { openTaggedSession, refreshBuilderApproval, useBuilderFee } from '@/lib/polymarket/builder-fee';

export type { TradingSessionKey };

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Renew when less than this remains before expiry */
export const SESSION_RENEW_BUFFER_MS = 60 * 60 * 1000;

let publicClient: ReturnType<typeof createPublicClient> | null = null;
let secureClient: SecureClient | null = null;
let activeSession: PerpsSession | null = null;
/** The wallet client the current session was opened with (for the funding client). */
let lastWalletClient: WalletClient | null = null;

/**
 * A new signer has no Polymarket Deposit Wallet yet, and PerpsX can create one
 * (gasless, via the funding client). The UI asks the user to set it up instead
 * of silently trading as the bare EOA.
 */
export class WalletSetupRequiredError extends Error {
  constructor() {
    super('Set up your Polymarket wallet to start trading');
    this.name = 'WalletSetupRequiredError';
  }
}
let sessionListenerAbort: AbortController | null = null;
const sessionHandlers = new Set<(event: PerpsSessionEvent) => void>();
const metaListeners = new Set<() => void>();

/** Shared read-only client for public market data. */
export function getPublicClient() {
  if (!publicClient) {
    publicClient = createPublicClient();
  }
  return publicClient;
}

export function getStoredCredentials(wallet?: string) {
  if (wallet) return loadStoredCredentials(wallet);
  return activeSession?.credentials ?? null;
}

export function setStoredCredentials(creds: PerpsCredentials | null, wallet?: string) {
  if (creds && wallet) saveStoredCredentials(wallet, creds);
  if (!creds) clearStoredCredentials();
}

export function getActiveSession() {
  return activeSession;
}

export function getSessionMeta() {
  const creds = activeSession?.credentials;
  const expiresAt = creds?.expiresAt ?? null;
  const expired = !!activeSession && expiresAt != null && expiresAt <= Date.now();
  const nearExpiry = !!activeSession && !expired && expiresAt != null
    && expiresAt - Date.now() <= SESSION_RENEW_BUFFER_MS;
  const identity = secureClient?.account ?? null;
  return {
    connected: !!activeSession && !expired,
    expired,
    nearExpiry,
    expiresAt,
    proxy: creds?.proxy ?? null,
    /** Polymarket account (funder) wallet this session trades as. */
    accountWallet: identity?.wallet ?? null,
    /** EOA that signs for the account. */
    signer: identity?.signer ?? null,
    /** Deposit Wallet / Safe / Proxy / EOA, as a plain string. */
    walletType: identity ? String(identity.walletType) : null,
  };
}

export function onSessionMetaChange(listener: () => void) {
  metaListeners.add(listener);
  return () => { metaListeners.delete(listener); };
}

function notifySessionMeta() {
  for (const l of metaListeners) {
    try { l(); } catch { /* */ }
  }
}

export function isSessionExpired(): boolean {
  return getSessionMeta().expired;
}

/** Session usable for trading (open and not expired). */
export function requireSession(): PerpsSession {
  if (!activeSession) throw new Error('Connect wallet to open a Polymarket Perps session');
  if (isSessionExpired()) {
    throw new Error('Perps session expired — renew session to continue trading');
  }
  return activeSession;
}

export function onSessionEvent(handler: (event: PerpsSessionEvent) => void) {
  sessionHandlers.add(handler);
  return () => { sessionHandlers.delete(handler); };
}

async function runSessionEventLoop(session: PerpsSession, signal: AbortSignal) {
  try {
    await session.connect();
  } catch {
    /* WS reconnect handled by SDK */
  }

  try {
    for await (const event of session) {
      if (signal.aborted) break;
      for (const handler of sessionHandlers) {
        try { handler(event); } catch { /* */ }
      }
    }
  } catch {
    if (!signal.aborted) {
      /* listener ended — session may reconnect on next open */
    }
  }
}

function startSessionListener(session: PerpsSession) {
  sessionListenerAbort?.abort();
  sessionListenerAbort = new AbortController();
  void runSessionEventLoop(session, sessionListenerAbort.signal);
}

export function getSecureClient() {
  return secureClient;
}

/** Secure client required for deposits, withdrawals, and approvals. */
export function requireSecureClient(): SecureClient {
  if (!secureClient) {
    throw new Error('Connect wallet and wait for your Perps session before funding');
  }
  return secureClient;
}

function secureClientOptions(walletClient: WalletClient, accountWallet?: string) {
  const address = walletClient.account?.address;
  if (!address) throw new Error('Wallet address unavailable');

  const signer = signerFrom(walletClient);

  // `wallet` is the Polymarket ACCOUNT (funder) wallet, not the signer.
  //
  // Omitting it makes the SDK resolve the signer's deterministic Polymarket
  // Deposit Wallet, which is the account polymarket.com itself provisions, so
  // balances, positions and deposits line up with the user's real Polymarket
  // account. Passing the signer's own EOA here — as this previously did —
  // explicitly opts into trading as a bare EOA account instead: a user with an
  // existing Polymarket account would connect and see an empty account, and
  // deposits would fund the wrong wallet.
  //
  // `accountWallet` is only set when the user explicitly picks a different
  // Polymarket wallet they control (Deposit Wallet, Poly Safe, or Poly Proxy),
  // or when the Deposit Wallet turns out not to exist yet — see
  // resolveAccountWallet below.
  //
  // Deliberately no `apiKey` here. Attaching a relayer/builder apiKey to this
  // client threads its authorize() headers into every request this client
  // makes, including the WS session handshake — it broke the trading session
  // entirely when tried earlier. Gasless needs its own client scoped to
  // deposit/withdraw only, never this one.
  return accountWallet ? { wallet: accountWallet, signer } : { signer };
}

const PERPS_API = 'https://api.perpetuals.polymarket.com';

/**
 * Whether this address already has a Polymarket Perps account (public lookup,
 * no signature). Unknown on a network error, so callers fall back to the
 * usual flow.
 */
export async function isPerpsAccountRegistered(address: string): Promise<boolean> {
  try {
    const res = await fetch(`${PERPS_API}/v1/info/registered?address=${address.toLowerCase()}`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return false;
    return (await res.json() as { registered?: unknown }).registered === true;
  } catch {
    return false;
  }
}

/** The SDK's message when it wants to deploy a Deposit Wallet and cannot. */
function needsWalletDeployment(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /deposit wallet deployment requires|relayer api key|builder api key/i.test(msg);
}

/**
 * The Polymarket account this session trades as: the resolved funder wallet,
 * the signer that controls it, and how they relate. Surface this in the UI so
 * the user can confirm they are on the account they expect before funding.
 */
export function getAccountIdentity() {
  return secureClient?.account ?? null;
}

/**
 * One session open at a time. Each open without reusable credentials creates
 * a new delegated key ("proxy") at Polymarket, and the venue caps how many a
 * wallet may hold (`proxy_limit_reached`). Concurrent callers — the auth sync,
 * the renew timer, React's development double-mount — share one attempt
 * instead of each creating a key.
 */
let openInflight: { key: string; promise: Promise<PerpsSession> } | null = null;

function singleFlight(key: string, run: () => Promise<PerpsSession>): Promise<PerpsSession> {
  if (openInflight?.key === key) return openInflight.promise;
  const promise = run().finally(() => { if (openInflight?.promise === promise) openInflight = null; });
  openInflight = { key, promise };
  return promise;
}

/**
 * The same, across tabs. Two tabs opening at once would each create a key, so
 * opening holds a browser-wide lock per signer: the second tab waits, then
 * finds and reuses the key the first one stored.
 */
function withSessionLock<T>(signer: string, run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return run();
  return locks.request(`perpsx-session:${signer}`, run) as Promise<T>;
}

export function openPolymarketSession(
  walletClient: WalletClient,
  resume?: PerpsCredentials | null,
  accountWallet?: string,
): Promise<PerpsSession> {
  const signer = walletClient.account?.address?.toLowerCase() ?? '';
  return singleFlight(`open:${signer}:${accountWallet?.toLowerCase() ?? ''}`, () => withSessionLock(signer, () => openSessionOnce(walletClient, resume, accountWallet)));
}

async function openSessionOnce(
  walletClient: WalletClient,
  resume?: PerpsCredentials | null,
  accountWallet?: string,
): Promise<PerpsSession> {
  const { createSecureClient } = await import('@polymarket/client');

  const signerAddress = walletClient.account?.address;
  if (!signerAddress) throw new Error('Wallet address unavailable');

  /**
   * Open against the Polymarket Deposit Wallet, falling back to the signer's
   * own EOA when that wallet does not exist yet.
   *
   * Omitting `wallet` resolves the signer's deterministic Deposit Wallet, which
   * is what we want for anyone who already has a Polymarket account. For a new
   * signer that wallet is only an address — nothing is deployed on chain, and
   * deploying it goes through the relayer, which needs a Relayer or Builder API
   * key on the client.
   *
   * We cannot attach one. `apiKey` lives on the shared client options, so it
   * would also be applied to the Perps WebSocket handshake — and browsers
   * cannot set custom headers on a WebSocket upgrade, which breaks the trading
   * session outright. That is the failure this used to hit.
   *
   * So a signer with no Deposit Wallet trades as its own EOA, which needs no
   * deployment and can be funded immediately. Anyone with an existing
   * Polymarket account still gets that account, because theirs is deployed.
   */
  const openWith = async (wallet: string | undefined, allowResume: boolean) => {
    const client = await createSecureClient(secureClientOptions(walletClient, wallet));
    const resolved = client.account.wallet;
    // Caller-supplied credentials belong to the wallet we were asked to open.
    // On the fallback they would be another account's, so they are dropped.
    const existing = (allowResume ? resume : null) ?? loadStoredCredentials(resolved);
    const reusable = existing && existing.expiresAt > Date.now() ? existing : null;
    // Tagged with the PerpsX builder only when the fee is switched on (see
    // lib/polymarket/builder-fee.ts). Resumed sessions need the tag too:
    // stored credentials do not carry attribution.
    const open = (request: Parameters<typeof client.openPerpsSession>[0] & object) =>
      openTaggedSession((r) => client.openPerpsSession(r), request, resolved);
    if (reusable) return { client, session: await open({ credentials: reusable }), resolved };
    const create = () => open({ expiresIn: SESSION_TTL_MS, label: SESSION_LABEL });
    try {
      return { client, session: await create(), resolved };
    } catch (err) {
      // Every slot is taken. Free one and retry once; if nothing can be
      // freed, the original error reaches the user.
      if (!isProxyLimitError(err) || !(await freeSessionSlots(client))) throw err;
      return { client, session: await create(), resolved };
    }
  };

  // Go straight to the account this signer last used. Retrying the Deposit
  // Wallet every time meant a signer without one asked the wallet for a fresh
  // signature on every page load, only to fail and fall back — so the user had
  // to re-sign on each refresh.
  // Saved credentials for the signer's own address mean this browser already
  // traded as that account (the pre-wallet-setup path); keep using it.
  // With nothing remembered (a new browser, or after clearing data), someone
  // who already trades on Perps as their wallet's own address keeps that
  // account, as PerpsX always opened it, instead of being offered a new one.
  const preferred = accountWallet
    ?? loadResolvedAccount(signerAddress)
    ?? (loadStoredCredentials(signerAddress) ? signerAddress : undefined)
    ?? (await isPerpsAccountRegistered(signerAddress) ? signerAddress : undefined);

  let opened: Awaited<ReturnType<typeof openWith>>;
  try {
    opened = await openWith(preferred, true);
  } catch (err) {
    // Only retried for this one cause, only when we picked the wallet
    // ourselves, and only once.
    if (preferred === signerAddress || accountWallet || !needsWalletDeployment(err)) throw err;
    // Create the user's Polymarket Deposit Wallet when the server can (the way
    // polymarket.com does). Only fall back to trading as the bare EOA when it
    // cannot, e.g. no Builder credentials configured.
    if (await walletSetupAvailable()) throw new WalletSetupRequiredError();
    opened = await openWith(signerAddress, false);
  }

  secureClient = opened.client;
  activeSession = opened.session;
  lastWalletClient = walletClient;
  saveResolvedAccount(signerAddress, opened.resolved);

  // Credentials belong to the resolved Polymarket ACCOUNT wallet, not the
  // signer: one signer can control several Polymarket wallets, and keying on
  // the signer would hand one account's credentials to another.
  saveStoredCredentials(opened.resolved, activeSession.credentials);
  startSessionListener(activeSession);
  notifySessionMeta();
  void refreshBuilderApproval(activeSession);
  return activeSession;
}

/** Lifetime of the unlabelled key used only to list and delete keys. */
const RECOVERY_TTL_MS = 10 * 60 * 1000;

/**
 * Recover from `proxy_limit_reached`. Opens a short-lived unlabelled key (it
 * does not count toward the limit), lists every key on the account with it,
 * and deletes what `slotsToFree` picks, each signed by the wallet. Returns
 * whether at least one slot was freed.
 */
async function freeSessionSlots(client: SecureClient): Promise<boolean> {
  const recovery = await client.openPerpsSession({ expiresIn: RECOVERY_TTL_MS });
  try {
    const keys = await fetchSessionKeys(recovery.credentials);
    const doomed = slotsToFree(keys);
    if (!doomed.length) return false;
    pushToast(`Polymarket's limit of trading sessions is full. Approve ${doomed.length} signature${doomed.length === 1 ? '' : 's'} in your wallet to clear old ones.`, 'info');
    let freed = 0;
    for (const k of doomed) if (await revokeProxyWith(client, k.proxy)) freed += 1;
    return freed > 0;
  } finally {
    await recovery.close().catch(() => {});
  }
}

/**
 * Force a new session (the wallet prompts to sign). The replaced key is
 * always revoked at Polymarket: an expired key still holds one of the
 * account's limited slots until it is deleted.
 */
export function renewPolymarketSession(
  walletClient: WalletClient,
  accountWallet?: string,
): Promise<PerpsSession> {
  const signer = walletClient.account?.address;
  if (!signer) return Promise.reject(new Error('Wallet address unavailable'));
  return singleFlight(`renew:${signer.toLowerCase()}`, async () => {
    // Keep trading as the same Polymarket account across a renewal.
    const current = accountWallet ?? secureClient?.account.wallet;
    const previous = activeSession?.credentials ?? (current ? loadStoredCredentials(current) : null);
    clearStoredCredentials();
    if (!accountWallet) clearResolvedAccount();
    await closePolymarketSession();
    const session = await withSessionLock(signer.toLowerCase(), () => openSessionOnce(walletClient, null, current));
    if (previous && previous.proxy.toLowerCase() !== session.credentials.proxy.toLowerCase()) {
      await revokeProxy(previous.proxy);
    }
    return session;
  });
}

async function revokeProxy(proxy: string): Promise<boolean> {
  return secureClient ? revokeProxyWith(secureClient, proxy) : false;
}

async function revokeProxyWith(client: SecureClient, proxy: string): Promise<boolean> {
  try {
    await client.revokePerpsCredentials({ proxy });
    return true;
  } catch {
    return false;
  }
}

/**
 * Revoke the delegated credentials at Polymarket, not just locally.
 *
 * Deleting the browser copy leaves the credential valid at the exchange for the
 * rest of its 7-day life, so a user who clears their data on a shared machine
 * believing the session is gone would still be exposed. Returns whether the
 * revocation actually reached Polymarket, so the UI can tell the truth when it
 * did not.
 */
export async function revokePolymarketSession(): Promise<boolean> {
  // The venue revokes by proxy address; calling without one was always rejected.
  const proxy = activeSession?.credentials.proxy
    ?? (secureClient ? loadStoredCredentials(String(secureClient.account.wallet))?.proxy : undefined);
  return proxy ? revokeProxy(proxy) : false;
}


/** Every key on the account, expired ones included, read with the given key. */
async function fetchSessionKeys(creds: PerpsCredentials): Promise<TradingSessionKey[]> {
  const { PerpsCredentialsResponseSchema } = await import('@polymarket/bindings/perps');
  const res = await fetch(`${PERPS_API}/v1/account/credentials`, {
    headers: { 'POLYMARKET-PROXY': creds.proxy, 'POLYMARKET-SECRET': creds.secret },
  });
  if (!res.ok) throw new Error(`Polymarket returned ${res.status}`);
  const { keys } = PerpsCredentialsResponseSchema.parse(await res.json());
  return toSessionKeys(keys, creds.proxy, Date.now());
}

/**
 * Every trading key this wallet holds at Polymarket, read with the current
 * session's own key. Expired keys are included: they keep a slot of the
 * account's limit until deleted, so the user can clear them too.
 */
export async function listTradingSessionKeys(): Promise<TradingSessionKey[]> {
  const creds = activeSession?.credentials;
  if (!creds) throw new Error('Open your trading session first');
  return fetchSessionKeys(creds);
}

/** Keys "sign out other sessions" deletes: other PerpsX browsers, and any expired labelled key. */
export function otherSessionKeys(keys: TradingSessionKey[]): TradingSessionKey[] {
  const expired = expiredLabelled(keys);
  return [...keys.filter((k) => k.perpsx && !k.current && !k.expired), ...expired];
}

/**
 * Revoke the PerpsX keys other browsers and devices hold, keeping this one,
 * plus every expired key. Each revocation is signed by the wallet. Live keys
 * made by polymarket.com or other apps are left alone so the user is not
 * signed out there.
 */
export async function revokeOtherTradingSessions(
  onProgress?: (done: number, total: number) => void,
): Promise<{ revoked: number; failed: number }> {
  const others = otherSessionKeys(await listTradingSessionKeys());
  let revoked = 0;
  for (const key of others) {
    if (await revokeProxy(key.proxy)) revoked += 1;
    onProgress?.(revoked, others.length);
  }
  return { revoked, failed: others.length - revoked };
}

export async function closePolymarketSession() {
  sessionListenerAbort?.abort();
  sessionListenerAbort = null;
  if (activeSession) {
    try { await activeSession.close(); } catch { /* */ }
  }
  activeSession = null;
  secureClient = null;
  lastWalletClient = null;
  useBuilderFee.setState({ approved: null, approvedRate: null, promptOpen: false, selfBuilderAccount: false });
  notifySessionMeta();
}

/**
 * Create the signer's Polymarket Deposit Wallet through the funding client
 * (gasless; the relayer deploys it) and make it this signer's account. The
 * caller then opens the trading session as usual, which now resolves to it.
 * Returns the Deposit Wallet address.
 */
/**
 * For people who already trade on PerpsX as their wallet's own address (the
 * account PerpsX used before Polymarket wallet setup existed): remember that
 * account so the next session opens it instead of offering a new wallet,
 * which would be empty and split their funds.
 */
export function rememberOwnWalletAccount(signer: string): void {
  saveResolvedAccount(signer, signer);
}

export async function setupPolymarketWallet(walletClient: WalletClient, onProgress?: (msg: string) => void): Promise<string> {
  const signer = walletClient.account?.address;
  if (!signer) throw new Error('Wallet address unavailable');
  onProgress?.('Sign in to set up your wallet…');
  await ensureFundingSession(walletClient);
  onProgress?.('Creating your Polymarket wallet…');
  const client = await getFundingClient(walletClient);
  const wallet = String(client.account.wallet);
  if (wallet.toLowerCase() === signer.toLowerCase()) throw new Error('The SDK resolved your own wallet instead of a Polymarket wallet');
  saveResolvedAccount(signer, wallet);
  return wallet;
}

/**
 * Funding client for the current account when it is a Polymarket Deposit
 * Wallet and the server can sign relayer requests; null otherwise (own-wallet
 * accounts, or setup unavailable), in which case the trading client is used
 * and the user pays gas.
 */
export async function getFundingClientForActiveAccount(): Promise<SecureClient | null> {
  if (!secureClient || !lastWalletClient) return null;
  const wallet = String(secureClient.account.wallet);
  const signer = lastWalletClient.account?.address;
  if (!signer || wallet.toLowerCase() === signer.toLowerCase()) return null;
  if (!(await walletSetupAvailable())) return null;
  await ensureFundingSession(lastWalletClient);
  return getFundingClient(lastWalletClient, wallet);
}

export async function ensureTradingApprovals() {
  const client = requireSecureClient();
  await client.setupTradingApprovals();
}
