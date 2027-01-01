'use client';

import {
  createPublicClient,
  WalletType,
  type PerpsCredentials,
  type PerpsSession,
  type SecureClient,
} from '@polymarket/client';
import { signerFrom } from '@polymarket/client/viem';
import type { WalletClient } from 'viem';
import type { PerpsSessionEvent } from '@polymarket/bindings/subscriptions';
import type { ApiKeyCreds } from '@polymarket/bindings/clob';
import { clearAccountCredentials, clearClobApiCredentials, clearSessionCredentials, clearStoredCredentials, loadClobApiCredentials, loadCredentialsForSigner, loadResolvedAccount, loadSessionCredentials, loadStoredCredentials, prepareSecureCredentialStorage, saveClobApiCredentials, saveResolvedAccount, saveSessionCredentials } from '@/lib/polymarket/credentials';
import { ensureFundingSession, getFundingClient, walletSetupAvailable } from '@/lib/polymarket/funding-client';
import { otherPerpsxSessions, SESSION_LABEL, toSessionKeys, type TradingSessionKey } from '@/lib/polymarket/session-keys';
import { matchesConfiguredAttribution, connectPerpsSessionOnce, openTaggedSession, refreshBuilderApproval, refreshBuilderFeeSettings, useBuilderFee } from '@/lib/polymarket/builder-fee';
import { resolveSessionAccount, SESSION_LOCK_WAIT_TIMEOUT_MS, SESSION_RESTORE_UI_TIMEOUT_MS, SessionLockWaitTimeoutError, withBoundedSessionLock } from '@/lib/polymarket/session-restore';
import { isSessionDiagnosticsEnabled, logSessionDiagnostic, maskWallet, sessionIdFingerprint } from '@/lib/polymarket/session-diagnostics';
import { projectBuilderWorkerCredentials } from '@/lib/polymarket/builder-worker-credentials';
import { errorTextForMatching } from '@/lib/polymarket/error-text';
import { SessionRegistrationRejectedError } from '@/lib/polymarket/session-errors';

export type { TradingSessionKey };

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_RESUME_SKEW_MS = 60 * 1000;
/** Renew when less than this remains before expiry */
export const SESSION_RENEW_BUFFER_MS = 60 * 60 * 1000;

let publicClient: ReturnType<typeof createPublicClient> | null = null;
let secureClient: SecureClient | null = null;
const preparedSecureClients = new WeakMap<WalletClient, Map<string, Promise<SecureClient>>>();
let activeSession: PerpsSession | null = null;
const labelledProxies = new Set<string>();
export function isLabelledPerpsXSession(proxy: string) {
  return labelledProxies.has(proxy.toLowerCase());
}
export type SessionRestoreState = 'idle' | 'restoring' | 'approval_required' | 'failed' | 'timed_out';
export type SessionRestoreStage = 'initializing' | 'account_lookup' | 'credential_check' | 'waiting_for_another_tab' | 'polymarket' | 'ready' | 'failed';
const restoreBySigner = new Map<string, { state: SessionRestoreState; stage: SessionRestoreStage }>();
let latestRestoreSigner: string | null = null;
let lastSessionOpenMode: 'resumed' | 'created' = 'created';
const sessionOpenModeBySigner = new Map<string, 'resumed' | 'created'>();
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

export async function getStoredCredentials(wallet?: string) {
  if (wallet) {
    return (await loadCredentialsForSigner(wallet))?.credentials ?? null;
  }
  return activeSession?.credentials ?? null;
}

export async function setStoredCredentials(creds: PerpsCredentials | null, wallet?: string): Promise<void> {
  if (creds && wallet) {
    const signer = lastWalletClient?.account?.address;
    const account = secureClient?.account.wallet;
    if (signer && account && signer.toLowerCase() === wallet.toLowerCase()) await saveSessionCredentials(signer, String(account), creds);
    else await saveSessionCredentials(wallet, loadResolvedAccount(wallet) ?? wallet, creds);
  }
  if (!creds) {
    const signer = lastWalletClient?.account?.address;
    const account = secureClient?.account.wallet;
    if (signer && account) await clearSessionCredentials(signer, String(account));
    else await clearStoredCredentials();
  }
}

export function getActiveSession() {
  return activeSession;
}

export function getSessionRestoreState(wallet?: string): SessionRestoreState {
  const signer = wallet?.toLowerCase();
  if (signer) {
    const status = restoreBySigner.get(signer);
    if (status && status.state !== 'idle') return status.state;
    if (activeSession && secureClient?.account.signer.toLowerCase() === signer) return 'idle';
    return getCachedRestoreState(wallet!);
  }
  return latestRestoreSigner ? restoreBySigner.get(latestRestoreSigner)?.state ?? 'idle' : 'idle';
}

export function getSessionRestoreStage(wallet?: string): SessionRestoreStage {
  if (wallet) return restoreBySigner.get(wallet.toLowerCase())?.stage ?? 'initializing';
  return latestRestoreSigner ? restoreBySigner.get(latestRestoreSigner)?.stage ?? 'initializing' : 'initializing';
}

export function isSessionOpenPending(wallet?: string): boolean {
  if (!wallet) return openInflight.size > 0;
  return openInflight.has(`session:${wallet.toLowerCase()}`);
}

function getCachedRestoreState(wallet: string): SessionRestoreState {
  // Credential storage is now asynchronous/encrypted. Never infer that
  // authorization is missing from a synchronous cache miss; auth sync will
  // validate the persisted credential before deciding to request approval.
  void wallet;
  return 'idle';
}

export function getLastSessionOpenMode(wallet?: string): 'resumed' | 'created' {
  return wallet ? sessionOpenModeBySigner.get(wallet.toLowerCase()) ?? lastSessionOpenMode : lastSessionOpenMode;
}

function setSessionRestoreState(state: SessionRestoreState, signer: string, stage?: SessionRestoreStage, reason?: string) {
  const key = signer.toLowerCase();
  const previous = restoreBySigner.get(key)?.state ?? 'idle';
  latestRestoreSigner = key;
  const resolvedStage = stage ?? (state === 'idle' ? 'ready' : state === 'failed' || state === 'approval_required' ? 'failed' : getSessionRestoreStage(key));
  restoreBySigner.set(key, { state, stage: resolvedStage });
  if (previous !== state) logSessionDiagnostic('restore_state_changed', {
    signer: maskWallet(key), previous, state, stage: resolvedStage, reason: reason ?? null,
  });
  notifySessionMeta();
}

/** Mark an authenticated signer as needing a Perps session only after saved credentials were checked. */
export function markSessionApprovalRequired(signer: string, reason = 'missing_saved_credential') {
  setSessionRestoreState('approval_required', signer, undefined, reason);
}

/** Keep access/API failures separate from a confirmed missing or expired session. */
export function markSessionRestoreFailed(signer: string) {
  setSessionRestoreState('failed', signer, undefined, 'restore_or_access_check_failed');
}

function setSessionRestoreStage(stage: SessionRestoreStage, signer: string) {
  const key = signer.toLowerCase();
  latestRestoreSigner = key;
  const previous = restoreBySigner.get(key);
  restoreBySigner.set(key, { state: previous?.state ?? 'restoring', stage });
  if (previous?.stage !== stage) logSessionDiagnostic('restore_stage_changed', { signer: maskWallet(key), previous: previous?.stage ?? null, stage });
  notifySessionMeta();
}

export function getSessionMeta(wallet?: string) {
  if (wallet && activeSession && secureClient?.account.signer.toLowerCase() !== wallet.toLowerCase()) {
    return {
      connected: false,
      expired: false,
      nearExpiry: false,
      expiresAt: null,
      proxy: null,
      accountWallet: null,
      signer: null,
      walletType: null,
    };
  }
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

/** Recover sessions that were restored without a builder tag during a transient status outage. */
export async function ensureBuilderAttributedSession(allowPendingApproval = false): Promise<PerpsSession> {
  const current = requireSession();
  const state = useBuilderFee.getState();
  if (state.selfBuilderAccount) return current;

  let settings = state.settings;
  if (!settings || state.sessionTaggedBuilder?.toLowerCase() !== settings.builderAddress.toLowerCase()) {
    settings = await refreshBuilderFeeSettings();
  }
  if (!settings) return current;
  if (matchesConfiguredAttribution(current.builderAttribution, settings) && useBuilderFee.getState().sessionTaggedBuilder?.toLowerCase() === settings.builderAddress.toLowerCase()) {
    if (useBuilderFee.getState().approved == null) await refreshBuilderApproval(current);
    return current;
  }

  // The SDK's resolved builderAttribution is undefined until the trader has a
  // positive saved approval. For a new-risk attempt, keep the current session
  // so the order gate can show the fee-consent prompt instead of misreporting
  // this expected first-use state as an attribution outage. No order is sent.
  if (allowPendingApproval) {
    await refreshBuilderApproval(current);
    const refreshed = useBuilderFee.getState();
    if (matchesConfiguredAttribution(current.builderAttribution, settings) && refreshed.sessionTaggedBuilder?.toLowerCase() === settings.builderAddress.toLowerCase()) return current;
    if (refreshed.approved !== true) return current;
  }

  const client = secureClient;
  if (!client) throw new Error('Secure Perps session client unavailable');
  const next = await openTaggedSession(
    (request) => client.openPerpsSession(request),
    { credentials: current.credentials },
    String(client.account.wallet),
  );
  const confirmed = matchesConfiguredAttribution(next.builderAttribution, settings);
  if (current !== activeSession || client !== secureClient) {
    await next.close().catch(() => {});
    throw new StaleSessionAttemptError();
  }
  if (!confirmed && !allowPendingApproval) {
    if (next !== current) await next.close().catch(() => {});
    throw new Error('PerpsX builder attribution is still unavailable');
  }
  if (next !== current) {
    activeSession = next;
    startSessionListener(next);
    await current.close().catch(() => {});
    notifySessionMeta();
  }
  await refreshBuilderApproval(next);
  return next;
}

export function onSessionEvent(handler: (event: PerpsSessionEvent) => void) {
  sessionHandlers.add(handler);
  return () => { sessionHandlers.delete(handler); };
}

async function runSessionEventLoop(session: PerpsSession, signal: AbortSignal) {
  try {
    await connectPerpsSessionOnce(session);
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

/**
 * Create a separate analytics proxy for the registered builder
 * Perps account. This intentionally does not replace the user's active trading
 * session, persist credentials in browser storage, or attach builder fee terms.
 * The caller must explicitly initiate this with the account owner's wallet.
 */
export async function createBuilderAnalyticsCredentials(
  walletClient: WalletClient,
  builderAccount: string,
): Promise<{ proxy: string; secret: string; expiresAt: number; account: string }> {
  const expected = builderAccount.toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(expected)) throw new Error('Configured builder account is invalid.');
  const client = await getPreparedSecureClient(walletClient, expected);
  const account = String(client.account.wallet);
  if (account.toLowerCase() !== expected) throw new Error('Connected signer did not resolve to the registered builder account.');

  // Polymarket support says unlabelled proxies do not consume one of the
  // account's 10 labelled-proxy slots; a new unlabelled proxy replaces the
  // prior unlabelled one. Keep this collector out of that capped list.
  const session = await client.openPerpsSession();
  try {
    // A harmless authenticated read proves the generated proxy can access the
    // intended account before any credential is revealed for worker setup.
    await session.fetchPortfolio();
    return projectBuilderWorkerCredentials({ credentials: session.credentials, expectedAccount: expected, resolvedAccount: account });
  } finally {
    // Closing releases the local stream; Polymarket credentials remain valid
    // until expiry. The worker can use them independently.
    await session.close().catch(() => {});
  }
}

/** Secure client required for deposits, withdrawals, and approvals. */
export function requireSecureClient(): SecureClient {
  if (!secureClient) {
    throw new Error('Connect wallet and wait for your Perps session before funding');
  }
  return secureClient;
}

function secureClientOptions(walletClient: WalletClient, accountWallet?: string, credentials?: ApiKeyCreds) {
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
  return {
    ...(accountWallet ? { wallet: accountWallet } : {}),
    signer,
    ...(credentials ? { credentials } : {}),
  };
}

async function getPreparedSecureClient(walletClient: WalletClient, accountWallet?: string, silent = false): Promise<SecureClient> {
  const signerAddress = walletClient.account?.address;
  if (!signerAddress) throw new Error('Wallet address unavailable');
  // The SDK's SecureClient credentials are separate from Perps session
  // credentials. Without reusing these CLOB API credentials, createSecureClient
  // asks for a wallet Authorization typed-data signature on every page load.
  const savedPerps = await loadCredentialsForSigner(signerAddress);
  // Match restore and prewarming on a fresh browser. Omitting wallet here
  // otherwise starts the SDK's separate default Deposit Wallet setup flow.
  const resolvedAccount = resolveSessionAccount(signerAddress, accountWallet, loadResolvedAccount(signerAddress), savedPerps?.accountWallet);
  const key = resolvedAccount.toLowerCase();
  let clients = preparedSecureClients.get(walletClient);
  if (!clients) {
    clients = new Map();
    preparedSecureClients.set(walletClient, clients);
  }
  let clientPromise = clients.get(key);
  if (!clientPromise) {
    clientPromise = (async () => {
      // Make sure IndexedDB encryption and writes work before allowing the SDK
      // to prompt for a new CLOB auth signature.
      await prepareSecureCredentialStorage();
      const credentials = await loadClobApiCredentials(signerAddress, resolvedAccount);
      if (silent && !credentials) throw new SessionApprovalRequiredError('client');
      const { createSecureClient } = await import('@polymarket/client');
      let client: SecureClient;
      try {
        client = await createSecureClient(secureClientOptions(walletClient, resolvedAccount, credentials ?? undefined));
      } catch (error) {
        // A cached CLOB API key can be revoked or rotated server-side while the
        // separately scoped Perps session key remains valid. Retry once through
        // the SDK's normal owner-authorized create/derive flow. Never clear the
        // Perps credential and never retry transport, signing, or server errors.
        const status = error && typeof error === 'object' && 'status' in error
          ? Number((error as { status?: unknown }).status)
          : NaN;
        if (!credentials || (status !== 400 && status !== 401)) throw error;
        await clearClobApiCredentials(signerAddress, resolvedAccount);
        if (silent) throw new SessionApprovalRequiredError('client');
        console.info('[perps-session] cached-clob-credential-rejected', { status, retry: 'fresh_authorization' });
        client = await createSecureClient(secureClientOptions(walletClient, resolvedAccount));
      }
      if (client.account.wallet.toLowerCase() !== key || client.account.signer.toLowerCase() !== signerAddress.toLowerCase()) {
        throw new Error('Polymarket account or signer mismatch');
      }
      // Keep the SDK's separate, sensitive API credentials encrypted and
      // account-scoped so subsequent refreshes authenticate without a prompt.
      await saveClobApiCredentials(signerAddress, String(client.account.wallet), client.credentials);
      return client;
    })();
    clients.set(key, clientPromise);
  }
  try {
    return await clientPromise;
  } catch (error) {
    clients.delete(key);
    throw error;
  }
}

/** Prepare the read/signing client before the UI can offer a new session approval. */
export function preparePolymarketSessionClient(walletClient: WalletClient, accountWallet?: string): Promise<SecureClient> {
  return getPreparedSecureClient(walletClient, accountWallet);
}

function debugSessionRestore(event: 'no-creds' | 'expired' | 'resume-ok' | 'resume-failed' | 'waiting-for-privy') {
  console.debug(`[perps-session] ${event}`);
}

const PERPS_API = 'https://api.perpetuals.polymarket.com';

/**
 * Whether this address already has a Polymarket Perps account (public lookup,
 * no signature). Unknown on a network error, so callers stop and let the user
 * retry instead of treating an outage as proof that no account exists.
 */
export type PerpsAccountRegistration = 'registered' | 'not_registered' | 'unknown';

export class PerpsAccountLookupError extends Error {
  constructor() {
    super('Could not verify your Polymarket Perps account. Try again before setting up a wallet.');
    this.name = 'PerpsAccountLookupError';
  }
}

export class SessionApprovalRequiredError extends Error {
  constructor(readonly reason: 'expired' | 'revoked' | 'missing' | 'client') {
    const detail = reason === 'client'
      ? 'Reconnect your Polymarket account to verify the saved trading session.'
      : reason === 'expired'
      ? 'Your Polymarket trading session expired. Approve a new session to trade.'
      : reason === 'revoked'
        ? 'Polymarket no longer accepts this browser’s trading session. Approve a new session to continue.'
        : 'Approve a Polymarket trading session to trade on this browser.';
    super(detail);
    this.name = 'SessionApprovalRequiredError';
  }
}

export class SessionRestoreUnavailableError extends Error {
  constructor() {
    super('Could not verify the saved Polymarket session. Check your connection and retry; no new session was requested.');
    this.name = 'SessionRestoreUnavailableError';
  }
}

export async function isPerpsAccountRegistered(address: string): Promise<PerpsAccountRegistration> {
  const startedAt = Date.now();
  try {
    const res = await fetch(`${PERPS_API}/v1/info/registered?address=${address.toLowerCase()}`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      logSessionDiagnostic('registration_validation_response', { signer: maskWallet(address), status: res.status, elapsedMs: Date.now() - startedAt, result: 'unknown' });
      return 'unknown';
    }
    const registered = (await res.json() as { registered?: unknown }).registered;
    if (registered === true) {
      logSessionDiagnostic('registration_validation_response', { signer: maskWallet(address), status: res.status, elapsedMs: Date.now() - startedAt, result: 'registered' });
      return 'registered';
    }
    if (registered === false) {
      logSessionDiagnostic('registration_validation_response', { signer: maskWallet(address), status: res.status, elapsedMs: Date.now() - startedAt, result: 'not_registered' });
      return 'not_registered';
    }
    logSessionDiagnostic('registration_validation_response', { signer: maskWallet(address), status: res.status, elapsedMs: Date.now() - startedAt, result: 'unknown' });
    return 'unknown';
  } catch {
    logSessionDiagnostic('registration_validation_response', { signer: maskWallet(address), elapsedMs: Date.now() - startedAt, result: 'unavailable' });
    return 'unknown';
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
const openInflight = new Map<string, Promise<PerpsSession>>();

function singleFlight(key: string, run: () => Promise<PerpsSession>): Promise<PerpsSession> {
  const existing = openInflight.get(key);
  if (existing) return existing;
  const promise = run().finally(() => {
    if (openInflight.get(key) !== promise) return;
    openInflight.delete(key);
    notifySessionMeta();
  });
  openInflight.set(key, promise);
  return promise;
}

/**
 * The same, across tabs. Two tabs opening at once would each create a key, so
 * opening holds a browser-wide lock per signer: the second tab waits, then
 * finds and reuses the key the first one stored.
 */
function withSessionLock<T>(signer: string, run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  setSessionRestoreStage('waiting_for_another_tab', signer);
  return withBoundedSessionLock(signer, run, locks, SESSION_LOCK_WAIT_TIMEOUT_MS);
}

export function openPolymarketSession(
  walletClient: WalletClient,
  accountWallet?: string,
  isCurrent: () => boolean = () => true,
  intent: 'restore' | 'authorize' | 'replace-expired' = 'authorize',
): Promise<PerpsSession> {
  const signer = walletClient.account?.address?.toLowerCase() ?? '';
  const flightKey = `session:${signer}`;
  const existing = openInflight.get(flightKey);
  if (existing) {
    return existing.catch((error) => {
      // A newer authentication identity may have joined the old signer flight.
      // Once that attempt has settled stale, start the new identity's attempt;
      // its saved credential is reconciled before any key can be created.
      if (error instanceof StaleSessionAttemptError && isCurrent()) {
        return openPolymarketSession(walletClient, accountWallet, isCurrent, intent);
      }
      throw error;
    });
  }
  return singleFlight(flightKey, async () => {
    setSessionRestoreState('restoring', signer, 'initializing');
    const startedAt = Date.now();
    const timeout = setTimeout(() => {
      if (restoreBySigner.get(signer)?.state === 'restoring') {
        restoreBySigner.set(signer, { state: 'timed_out', stage: getSessionRestoreStage(signer) });
        logSessionDiagnostic('restore_ui_timeout', { signer: maskWallet(signer), stage: getSessionRestoreStage(signer), elapsedMs: Date.now() - startedAt });
        notifySessionMeta();
        console.warn('[perps-session] restore exceeded UI deadline', {
          stage: getSessionRestoreStage(signer),
          elapsedMs: Date.now() - startedAt,
          outcome: 'still_pending',
        });
      }
    }, SESSION_RESTORE_UI_TIMEOUT_MS);
    try {
      const session = await withSessionLock(signer, () => openSessionOnce(walletClient, accountWallet, isCurrent, true, false, intent === 'restore', intent === 'replace-expired'));
      if (!isCurrent()) {
        await session.close().catch(() => {});
        throw new StaleSessionAttemptError();
      }
      setSessionRestoreState('idle', signer);
      void sessionIdFingerprint(session.credentials.proxy).then((fingerprint) => logSessionDiagnostic('session_restored', {
        signer: maskWallet(signer), maker: maskWallet(secureClient?.account.wallet), sessionFingerprint: fingerprint,
        expiresAt: new Date(session.credentials.expiresAt).toISOString(), mode: getLastSessionOpenMode(signer),
      }));
      return session;
    } catch (error) {
      if (error instanceof StaleSessionAttemptError) {
        setSessionRestoreState('idle', signer);
      } else {
        const failedAtStage = getSessionRestoreStage(signer);
        const reason = error instanceof SessionApprovalRequiredError ? error.reason
          : error instanceof SessionRestoreUnavailableError ? 'credential_validation_unavailable'
            : error instanceof PerpsAccountLookupError ? 'registration_lookup_unavailable'
              : error instanceof SessionLockWaitTimeoutError ? 'cross_tab_lock_timeout'
                : error instanceof Error ? error.name : 'unknown_error';
        setSessionRestoreState(error instanceof SessionApprovalRequiredError ? 'approval_required' : 'failed', signer, undefined, reason);
        console.warn('[perps-session] restore failed', {
          stage: failedAtStage,
          elapsedMs: Date.now() - startedAt,
          outcome: error instanceof SessionApprovalRequiredError ? error.reason : error instanceof SessionLockWaitTimeoutError ? 'lock_timeout' : 'failed',
        });
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  });
}

class StaleSessionAttemptError extends Error {
  constructor() {
    super('Wallet changed while the Polymarket session was opening.');
    this.name = 'StaleSessionAttemptError';
  }
}

async function openSessionOnce(
  walletClient: WalletClient,
  accountWallet?: string,
  isCurrent: () => boolean = () => true,
  allowResume = true,
  unlabelled = false,
  silent = false,
  replaceExpired = false,
): Promise<PerpsSession> {
  const signerAddress = walletClient.account?.address;
  if (!signerAddress) throw new Error('Wallet address unavailable');
  setSessionRestoreStage('initializing', signerAddress);

  const previousAccount = loadResolvedAccount(signerAddress);
  if (accountWallet && previousAccount && previousAccount.toLowerCase() !== accountWallet.toLowerCase()) {
    await clearAccountCredentials(signerAddress, previousAccount);
  }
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
    if (!isCurrent()) throw new StaleSessionAttemptError();
    const client = await getPreparedSecureClient(walletClient, wallet, silent);
    const resolved = client.account.wallet;
    if (wallet && resolved.toLowerCase() !== wallet.toLowerCase()) {
      throw new Error('Polymarket resolved a different account than the one selected. Reconnect the intended wallet and retry.');
    }
    let existing = allowResume ? await loadSessionCredentials(signerAddress, String(resolved)) : null;
    // Explicit approval after local expiry must work on the first click. If a
    // second tab already replaced the key, validate and reuse its replacement.
    if (replaceExpired && existing && existing.expiresAt <= Date.now() + SESSION_RESUME_SKEW_MS) existing = null;
    logSessionDiagnostic('account_and_credential_selected', {
      signer: maskWallet(signerAddress), maker: maskWallet(String(resolved)), credentialFound: !!existing,
      credentialExpiresAt: existing ? new Date(existing.expiresAt).toISOString() : null,
      credentialExpired: existing ? existing.expiresAt <= Date.now() : null,
    });
    if (existing) {
      if (existing.expiresAt <= Date.now() + SESSION_RESUME_SKEW_MS) {
        await clearSessionCredentials(signerAddress, String(resolved));
        debugSessionRestore('expired');
        logSessionDiagnostic('credential_validation', { result: 'expired_locally', expiresAt: new Date(existing.expiresAt).toISOString() });
        throw new SessionApprovalRequiredError('expired');
      }
      setSessionRestoreStage('credential_check', signerAddress);
    }
    const reusable = existing && existing.expiresAt > Date.now() ? existing : null;
    // Tagged with the PerpsX builder only when the fee is switched on (see
    // lib/polymarket/builder-fee.ts). Resumed sessions need the tag too:
    // stored credentials do not carry attribution.
    const open = (request: Parameters<typeof client.openPerpsSession>[0] & object) => {
      // Keep account recovery independent of the optional builder-attribution
      // handshake. Recovery must be able to create the venue's documented
      // unlabelled proxy even when builder status/terms are unavailable. The
      // fee gate can attach confirmed builder terms later by resuming these
      // credentials; resuming does not create another proxy.
      if (unlabelled) return client.openPerpsSession(request);
      return openTaggedSession((r) => client.openPerpsSession(r), request, resolved);
    };
    if (reusable) {
      let session: PerpsSession;
      try {
        // Supplying credentials uses the SDK's supported resume path. It
        // validates via the venue credential endpoint before opening the
        // authenticated WebSocket; no proxy is created on this path.
        session = await resumeSavedSession(open, reusable);
      } catch (error) {
        if (error instanceof SessionApprovalRequiredError) {
          await clearSessionCredentials(signerAddress, String(resolved));
          logSessionDiagnostic('credential_validation', {
            result: error.reason, sessionFingerprint: await sessionIdFingerprint(reusable.proxy),
            expiresAt: new Date(reusable.expiresAt).toISOString(),
          });
          throw error;
        }
        debugSessionRestore('resume-failed');
        logSessionDiagnostic('credential_validation', {
          result: 'temporarily_unavailable', sessionFingerprint: await sessionIdFingerprint(reusable.proxy),
          expiresAt: new Date(reusable.expiresAt).toISOString(),
        });
        throw error;
      }
      debugSessionRestore('resume-ok');
      lastSessionOpenMode = session.credentials.proxy.toLowerCase() === reusable.proxy.toLowerCase() ? 'resumed' : 'created';
      if (lastSessionOpenMode === 'created') logSessionDiagnostic('sdk_resume_returned_different_session', {
        signer: maskWallet(signerAddress), maker: maskWallet(String(resolved)),
        priorSessionFingerprint: await sessionIdFingerprint(reusable.proxy),
        priorExpiresAt: new Date(reusable.expiresAt).toISOString(),
        returnedSessionFingerprint: await sessionIdFingerprint(session.credentials.proxy),
        returnedExpiresAt: new Date(session.credentials.expiresAt).toISOString(),
      });
      sessionOpenModeBySigner.set(signerAddress.toLowerCase(), lastSessionOpenMode);
      return { client, session, resolved };
    }
    if (silent || (existing && !reusable)) throw new SessionApprovalRequiredError(existing ? 'expired' : 'missing');
    if (!isCurrent()) throw new StaleSessionAttemptError();
    if (allowResume) debugSessionRestore('no-creds');
    await prepareSecureCredentialStorage();
    const create = () => {
      logSessionDiagnostic('new_session_requested', { signer: maskWallet(signerAddress), maker: maskWallet(String(resolved)), reason: 'no_matching_saved_credential' });
      return open({ expiresIn: SESSION_TTL_MS, ...(unlabelled ? {} : { label: SESSION_LABEL }) }).catch((error: unknown) => {
        // The SDK can surface Polymarket's proxy-capacity response as only an
        // HTTP 422, without preserving `proxy_limit_reached` from the body.
        // Scope this translation to CreateProxy; a 422 elsewhere is not a
        // session-capacity signal. Never revoke a proxy from this catch.
        if (/\b422\b|unprocessable entity/i.test(errorTextForMatching(error))) {
          throw new SessionRegistrationRejectedError(error);
        }
        throw error;
      });
    };
    const session = await create();
    if (!unlabelled) labelledProxies.add(session.credentials.proxy.toLowerCase());
    lastSessionOpenMode = 'created';
    sessionOpenModeBySigner.set(signerAddress.toLowerCase(), lastSessionOpenMode);
    return { client, session, resolved };
  };

  // A persisted, account-scoped trading key is stronger evidence than the
  // public signer registration lookup: Perps accounts can be backed by a
  // Deposit Wallet whose address differs from the connected signer. Validate
  // that existing key against Polymarket first, or a false negative for the
  // signer sends returning users into wallet deployment and asks them to sign
  // again on every refresh. Registration lookup is only needed for a signer
  // that has no saved credential.
  const storedForSigner = await loadCredentialsForSigner(signerAddress);
  // Recovery passes an owner-verified Polymarket account explicitly. Checking
  // registration against the signer here is wrong for Deposit Wallet and
  // other account-backed setups where signer != account wallet; it can reject
  // an otherwise valid, owner-signed replacement after the user approves it.
  if (silent && !storedForSigner) throw new SessionApprovalRequiredError('missing');
  if (!storedForSigner && !accountWallet) {
    setSessionRestoreStage('account_lookup', signerAddress);
    const registration = await isPerpsAccountRegistered(signerAddress);
    logSessionDiagnostic('registration_lookup', { signer: maskWallet(signerAddress), result: registration });
    if (registration === 'unknown') throw new PerpsAccountLookupError();
    if (registration === 'not_registered') throw new WalletSetupRequiredError();
  }
  // With no prior mapping, use the connected signer; otherwise use the
  // explicitly remembered or credential-scoped Perps account.
  const preferred = resolveSessionAccount(signerAddress, accountWallet, loadResolvedAccount(signerAddress), storedForSigner?.accountWallet);

  let opened: Awaited<ReturnType<typeof openWith>>;
  setSessionRestoreStage('polymarket', signerAddress);
  try {
    opened = await openWith(preferred, allowResume);
  } catch (err) {
    // Only retried for this one cause, only when we picked the wallet
    // ourselves, and only once.
    if (silent || preferred === signerAddress || accountWallet || !needsWalletDeployment(err)) throw err;
    // Create the user's Polymarket Deposit Wallet when the server can (the way
    // polymarket.com does). Only fall back to trading as the bare EOA when it
    // cannot, e.g. no Builder credentials configured.
    if (await walletSetupAvailable()) throw new WalletSetupRequiredError();
    opened = await openWith(signerAddress, false);
  }

  if (!isCurrent()) {
    saveResolvedAccount(signerAddress, opened.resolved);
    try {
      await saveOpenedCredentials(opened, signerAddress);
    } finally {
      await opened.session.close().catch(() => {});
    }
    throw new StaleSessionAttemptError();
  }
  // Persist before exposing the session as ready. A newly created key that
  // cannot be stored securely is revoked and closed so refresh cannot trigger
  // another approval for a credential the browser lost. A resumed key already
  // has a durable encrypted copy, so a failed refresh-write must not invalidate it.
  await saveOpenedCredentials(opened, signerAddress);
  if (isCurrent() && activeSession && activeSession !== opened.session) {
    // Preserve the new session's already-resolved builder attribution.
    sessionListenerAbort?.abort();
    void activeSession.close().catch(() => {});
    useBuilderFee.setState({ approved: null, approvedRate: null, promptOpen: false });
  }
  if (!isCurrent()) {
    await opened.session.close().catch(() => {});
    throw new StaleSessionAttemptError();
  }
  secureClient = opened.client;
  activeSession = opened.session;
  lastWalletClient = walletClient;
  saveResolvedAccount(signerAddress, opened.resolved);

  // Credentials belong to the resolved Polymarket ACCOUNT wallet, not the
  // signer: one signer can control several Polymarket wallets, and keying on
  // the signer would hand one account's credentials to another.
  startSessionListener(activeSession);
  notifySessionMeta();
  if (isSessionDiagnosticsEnabled()) {
    // Read-only private account request: confirms the restored delegated key
    // can authorize a real Polymarket Perps operation without placing orders,
    // changing risk, signing, or moving funds.
    void activeSession.fetchPortfolio().then((portfolio) => {
      logSessionDiagnostic('authenticated_read_check', {
        result: 'ok', hasPortfolio: !!portfolio, signer: maskWallet(signerAddress), maker: maskWallet(opened.resolved),
      });
    }).catch((error: unknown) => {
      logSessionDiagnostic('authenticated_read_check', {
        result: 'failed', errorType: error instanceof Error ? error.name : 'UnknownError',
        signer: maskWallet(signerAddress), maker: maskWallet(opened.resolved),
      });
    });
  }
  void refreshBuilderApproval(activeSession);
  return activeSession;
}

async function saveOpenedCredentials(
  opened: { client: SecureClient; session: PerpsSession; resolved: string },
  signer: string,
): Promise<void> {
  try {
    await saveSessionCredentials(signer, String(opened.resolved), opened.session.credentials);
  } catch (error) {
    const resumed = getLastSessionOpenMode(signer) === 'resumed';
    if (!resumed) {
      await revokeProxyWith(opened.client, opened.session.credentials.proxy);
      await opened.session.close().catch(() => {});
      throw error;
    }
    logSessionDiagnostic('credential_refresh_persist_failed', {
      signer: maskWallet(signer), maker: maskWallet(String(opened.resolved)),
      sessionFingerprint: await sessionIdFingerprint(opened.session.credentials.proxy),
      result: 'kept_existing_encrypted_copy',
    });
  }
}

/**
 * Force a new session (the wallet prompts to sign). Callers may preserve the
 * previous key when a recovery attempt deliberately must not revoke anything.
 * An expired key still holds one of the account's limited slots until deleted.
 */
export function renewPolymarketSession(
  walletClient: WalletClient,
  accountWallet?: string,
  revokePrevious = true,
  unlabelled = false,
  isCurrent: () => boolean = () => true,
): Promise<PerpsSession> {
  const signer = walletClient.account?.address;
  if (!signer) return Promise.reject(new Error('Wallet address unavailable'));
  return singleFlight(`session:${signer.toLowerCase()}`, async () => {
    setSessionRestoreState('restoring', signer, 'initializing');
    const startedAt = Date.now();
    const timeout = setTimeout(() => {
      if (restoreBySigner.get(signer.toLowerCase())?.state !== 'restoring') return;
      restoreBySigner.set(signer.toLowerCase(), {
        state: 'timed_out',
        stage: getSessionRestoreStage(signer),
      });
      logSessionDiagnostic('renewal_ui_timeout', { signer: maskWallet(signer), stage: getSessionRestoreStage(signer), elapsedMs: Date.now() - startedAt });
      notifySessionMeta();
      console.warn('[perps-session] renewal exceeded UI deadline', {
        stage: getSessionRestoreStage(signer),
        elapsedMs: Date.now() - startedAt,
        outcome: 'still_pending',
      });
    }, SESSION_RESTORE_UI_TIMEOUT_MS);
    // Keep trading as the same Polymarket account across a renewal.
    const owner = secureClient?.account.signer.toLowerCase() === signer.toLowerCase();
    const current = accountWallet ?? (owner ? secureClient?.account.wallet : undefined) ?? loadResolvedAccount(signer) ?? undefined;
    let session: PerpsSession;
    let previous: PerpsCredentials | null | undefined;
    try {
      previous = owner && current?.toLowerCase() === secureClient?.account.wallet.toLowerCase()
        ? activeSession?.credentials
        : current ? await loadSessionCredentials(signer, current) : null;
      // Force a replacement without deleting the last known-good credential.
      // A rejected signature, transient API failure, or timeout must not turn a
      // valid saved session into a mandatory new approval on the next refresh.
      session = await withSessionLock(signer.toLowerCase(), () => openSessionOnce(walletClient, current, isCurrent, false, unlabelled));
      setSessionRestoreState('idle', signer);
    } catch (error) {
      setSessionRestoreState('failed', signer);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    if (isCurrent() && activeSession === session && !unlabelled && revokePrevious && previous && previous.proxy.toLowerCase() !== session.credentials.proxy.toLowerCase()) {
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
    ?? (secureClient ? (await loadStoredCredentials(String(secureClient.account.wallet)))?.proxy : undefined);
  return proxy ? revokeProxy(proxy) : false;
}


/** Every key on the account, expired ones included, read with the given key. */
async function fetchSessionKeys(creds: PerpsCredentials): Promise<TradingSessionKey[]> {
  const { PerpsCredentialsResponseSchema } = await import('@polymarket/bindings/perps');
  const startedAt = Date.now();
  const res = await fetch(`${PERPS_API}/v1/account/credentials`, {
    cache: 'no-store',
    headers: { 'POLYMARKET-PROXY': creds.proxy, 'POLYMARKET-SECRET': creds.secret },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    logSessionDiagnostic('credential_validation_response', { status: res.status, elapsedMs: Date.now() - startedAt, result: 'http_error' });
    throw new SessionCredentialRequestError(res.status);
  }
  const { keys } = PerpsCredentialsResponseSchema.parse(await res.json());
  logSessionDiagnostic('credential_validation_response', { status: res.status, elapsedMs: Date.now() - startedAt, keyCount: keys.length, result: 'ok' });
  return toSessionKeys(keys, creds.proxy, Date.now());
}

/**
 * Discover the complete Polymarket Perps credential list even when PerpsX has
 * no saved proxy secret. The SDK request intentionally omits `label`, creating
 * the documented unlabelled recovery proxy. Use the SDK's supported default
 * expiry: the API may reject an unusually short expiry, and this proxy does
 * not consume a labelled slot. Its secret is never stored by PerpsX.
 */
export async function discoverPolymarketSessionKeys(
  walletClient: WalletClient,
  accountWallet?: string,
): Promise<{
  accountWallet: string;
  recoveryProxy: string;
  sessions: TradingSessionKey[];
  /** Poll Polymarket's authenticated credential list after a signed deletion. */
  waitUntilRemoved(proxy: string): Promise<boolean>;
}> {
  let client: SecureClient;
  try {
    client = await preparePolymarketSessionClient(walletClient, accountWallet);
  } catch (error) {
    throw new SessionDiscoveryError('account', error);
  }
  let session: PerpsSession;
  try {
    // Omitting `label` is significant: Polymarket documents this as an
    // unlabelled recovery proxy, which replaces only the previous unlabelled
    // proxy and does not consume one of the ten labelled slots.
    session = await client.openPerpsSession();
  } catch (error) {
    throw new SessionDiscoveryError('create', error);
  }
  try {
    let sessions: TradingSessionKey[];
    try {
      sessions = await fetchSessionKeys(session.credentials);
    } catch (error) {
      throw new SessionDiscoveryError('list', error);
    }
    return {
      accountWallet: String(client.account.wallet).toLowerCase(),
      recoveryProxy: session.credentials.proxy.toLowerCase(),
      sessions,
      // DELETE can be accepted before the credential list reflects the removal.
      // Keep the temporary recovery secret inside this closure and wait for the
      // read model to confirm the selected slot is free before creating its
      // replacement. The secret is never returned to UI state or persisted.
      waitUntilRemoved: async (proxy: string) => {
        const target = proxy.toLowerCase();
        for (let attempt = 0; attempt < 10; attempt += 1) {
          const latest = await fetchSessionKeys(session.credentials);
          if (!latest.some((key) => key.proxy.toLowerCase() === target)) return true;
          if (attempt < 9) await new Promise((resolve) => setTimeout(resolve, 500));
        }
        return false;
      },
    };
  } finally {
    // Closing the client-side iterator does not delete its proxy; the API
    // response contains only public session metadata and the secret stays in
    // this function's memory.
    await session.close().catch(() => {});
  }
}

/** A safe, stage-aware discovery failure; never includes proxy credentials. */
export class SessionDiscoveryError extends Error {
  readonly venueCode: 'proxy_limit_reached' | 'insufficient_margin' | null;
  constructor(readonly stage: 'account' | 'create' | 'list', cause: unknown) {
    const status = getHttpStatus(cause);
    const label = stage === 'account' ? 'account setup' : stage === 'create' ? 'temporary recovery proxy creation' : 'credential-list request';
    super(`${label} failed${status ? ` (HTTP ${status})` : ''}`);
    this.name = 'SessionDiscoveryError';
    this.cause = cause;
    const raw = errorTextForMatching(cause);
    this.venueCode = /proxy_limit_reached/i.test(raw) ? 'proxy_limit_reached'
      : /insufficient_margin/i.test(raw) ? 'insufficient_margin' : null;
  }
}

function getHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as { status?: unknown; response?: { status?: unknown }; cause?: unknown };
  const status = value.status ?? value.response?.status;
  if (typeof status === 'number' && Number.isInteger(status)) return status;
  return value.cause && value.cause !== error ? getHttpStatus(value.cause) : undefined;
}

class SessionCredentialRequestError extends Error {
  constructor(readonly status: number) {
    super(`Polymarket returned ${status} while reading session credentials`);
    this.name = 'SessionCredentialRequestError';
  }
}

/**
 * Resume is a read-only SDK operation when credentials are supplied. The
 * official SDK validates them with GET /v1/account/credentials before opening
 * the authenticated WebSocket; it does not create a replacement proxy on this
 * path. Keep retries around that one authoritative operation so network blips
 * do not become an approval loop, while never retrying signed mutations.
 */
async function resumeSavedSession(
  open: (request: Parameters<SecureClient['openPerpsSession']>[0] & object) => Promise<PerpsSession>,
  credentials: PerpsCredentials,
): Promise<PerpsSession> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await open({ credentials });
    } catch (error) {
      const status = getHttpStatus(error) ?? null;
      const message = errorTextForMatching(error);
      const invalid = status === 401 || status === 403
        || /perps credentials (?:were not returned|are expired)|credential.*revoked/i.test(message);
      if (invalid) throw new SessionApprovalRequiredError(/expired/i.test(message) ? 'expired' : 'revoked');

      const transient = status === null || status === 408 || status === 425 || status === 429 || status >= 500;
      if (!transient || attempt === maxAttempts) throw new SessionRestoreUnavailableError();
      const baseDelayMs = 250 * (2 ** (attempt - 1));
      const jitterMs = Math.floor(Math.random() * 151);
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs + jitterMs));
    }
  }
  throw new SessionRestoreUnavailableError();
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

/**
 * Keys "sign out other sessions" deletes: other PerpsX browsers, any key handed
 * to an agent, and any expired labelled key.
 *
 * Agent keys are included because a user who signs out every other session
 * means it: leaving a live agent key behind would let an MCP server keep
 * trading after they believed they had closed everything.
 */
export function otherSessionKeys(keys: TradingSessionKey[]): TradingSessionKey[] {
  return otherPerpsxSessions(keys);
}

/**
 * Revoke only PerpsX browser keys on other devices. Agent credentials,
 * Polymarket keys, and keys made by other apps are never included.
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
  // Detach synchronously. A slow socket close must never clear the next signer.
  const closing = activeSession;
  activeSession = null;
  secureClient = null;
  lastWalletClient = null;
  useBuilderFee.setState({ approved: null, approvedRate: null, promptOpen: false, selfBuilderAccount: false, sessionTaggedBuilder: null });
  notifySessionMeta();
  if (closing) await closing.close().catch(() => {});
}

/**
 * Create the signer's Polymarket Deposit Wallet through the funding client
 * (gasless; the relayer deploys it) and make it this signer's account. The
 * caller then opens the trading session as usual, which now resolves to it.
 * Returns the Deposit Wallet address.
 */
export type PolymarketWalletSetupResult = {
  wallet: string;
  registration: Exclude<PerpsAccountRegistration, 'unknown'>;
};

export class DepositWalletVerificationError extends Error {
  constructor() {
    super('Polymarket did not confirm the Deposit Wallet deployment. PerpsX has not marked setup complete; retry to safely check its status.');
    this.name = 'DepositWalletVerificationError';
  }
}

export async function setupPolymarketWallet(walletClient: WalletClient, onProgress?: (msg: string) => void): Promise<PolymarketWalletSetupResult> {
  const signer = walletClient.account?.address;
  if (!signer) throw new Error('Wallet address unavailable');
  onProgress?.('Sign in to set up your wallet…');
  await ensureFundingSession(walletClient);
  onProgress?.('Creating your Polymarket wallet…');
  const client = await getFundingClient(walletClient);
  const wallet = String(client.account.wallet);
  if (client.account.signer.toLowerCase() !== signer.toLowerCase()
    || client.account.wallet.toLowerCase() !== wallet.toLowerCase()
    || client.account.walletType !== WalletType.DEPOSIT_WALLET
    || wallet.toLowerCase() === signer.toLowerCase()) throw new DepositWalletVerificationError();
  // createSecureClient only resolves after its Deposit Wallet deployment
  // transaction settles; validate the SDK's resulting signer/account identity
  // before persisting the mapping or telling the user setup succeeded. A retry
  // first rechecks that deterministic Deposit Wallet, avoiding a second deploy.
  saveResolvedAccount(signer, wallet);
  onProgress?.('Checking Polymarket Perps registration…');
  const registration = await isPerpsAccountRegistered(signer);
  if (registration === 'unknown') throw new PerpsAccountLookupError();
  return { wallet, registration };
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
