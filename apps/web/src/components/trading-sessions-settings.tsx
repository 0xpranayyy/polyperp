'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogOut, RefreshCw, ShieldOff, Upload } from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import { useStore } from '@/lib/store';
import { useTradingSession } from '@/hooks/use-trading-session';
import { closePolymarketSession, discoverPolymarketSessionKeys, getAccountIdentity, getSessionMeta, listTradingSessionKeys, otherSessionKeys, preparePolymarketSessionClient, renewPolymarketSession, revokeOtherTradingSessions, revokePolymarketSession, SessionDiscoveryError, setStoredCredentials, type TradingSessionKey } from '@/lib/polymarket/session';
import { sessionErrorMessage } from '@/lib/polymarket/session-errors';
import { listRegisteredTradingSessions, recordTradingSession, type RegisteredTradingSession } from '@/lib/polymarket/session-registry';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { upsertAccount } from '@/lib/accounts';
import { pushToast, useToastStore } from '@/lib/toast-store';
import { Button } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { parseSessionRecoveryImport, type ImportedTradingSession } from '@/lib/polymarket/session-recovery-import';

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const DAY_MS = 24 * 60 * 60 * 1000;
type RecoveryChoice = { accountWallet: string; proxy: string; label: string | null; expiresAt: number; revokedAt: number | null; perpsx: boolean; source: 'saved' | 'imported' | 'live' };
const recoveryKey = (session: Pick<RecoveryChoice, 'accountWallet' | 'proxy'>) => `${session.accountWallet.toLowerCase()}:${session.proxy.toLowerCase()}`;

function discoveryFailureMessage(error: unknown): string {
  if (!(error instanceof SessionDiscoveryError)) {
    return sessionErrorMessage(error, 'Could not start session discovery. Check the owner-wallet prompt and retry. No existing session was changed.');
  }
  if (error.stage === 'account') {
    return sessionErrorMessage(error.cause, `Polymarket authentication did not finish (${error.message}). The session list was not requested. No session was changed.`);
  }
  if (error.stage === 'create') {
    if (error.venueCode === 'insufficient_margin') {
      return `Polymarket rejected the unlabelled recovery-proxy request with insufficient_margin (${error.message}). This is not evidence of a session limit. No existing session was deleted; check the account’s available Perps margin and retry.`;
    }
    if (error.venueCode === 'proxy_limit_reached') {
      return `Polymarket returned proxy_limit_reached while PerpsX requested an unlabelled recovery proxy (${error.message}). No old session was deleted. Polymarket’s documented recovery flow says an unlabelled proxy should not use a labelled slot, so this response is an account/API mismatch. Do not revoke a guessed session. Save the time and HTTP status for Polymarket support; if you already have a credential-list response, import it under Advanced and choose only a confirmed expired PerpsX proxy.`;
    }
    return `Polymarket did not create the temporary, unlabelled recovery proxy (${error.message}). No existing session was deleted. Confirm the connected wallet is the Polymarket account owner and approve the wallet request. If this repeats, share the HTTP status and time with support.`;
  }
  return `The temporary recovery proxy was created, but Polymarket did not return the account session list (${error.message}). No existing session was deleted. Retry the list request; if it repeats, share the HTTP status and time with support.`;
}

function expiresIn(at: number): string {
  const ms = at - Date.now();
  if (ms >= DAY_MS) return `${Math.floor(ms / DAY_MS)}d`;
  return `${Math.max(1, Math.floor(ms / 3_600_000))}h`;
}

/**
 * Settings → Privacy: the trading keys this wallet holds at Polymarket. Each
 * browser or device that opens PerpsX gets one, and Polymarket caps how many a
 * wallet may hold, so users can sign out the ones they no longer use.
 */
export function TradingSessionsSettings({ recoveryOnly = false, prioritizeFullDiscovery = false }: { recoveryOnly?: boolean; prioritizeFullDiscovery?: boolean } = {}) {
  const { connected } = useTradingSession();
  const wallet = usePolymarketWalletClient();
  const { authenticated, walletReady, ensurePolygonWalletClient } = wallet;
  const { logout: privyLogout, login } = usePrivy();
  const logoutApp = useStore((s) => s.logout);
  const [keys, setKeys] = useState<TradingSessionKey[] | null>(null);
  const [error, setError] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [recoverySessions, setRecoverySessions] = useState<RegisteredTradingSession[] | null>(null);
  const [recoveryAccount, setRecoveryAccount] = useState<string | null>(null);
  const [selectedRecovery, setSelectedRecovery] = useState<string[]>([]);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [confirmActiveRecovery, setConfirmActiveRecovery] = useState(false);
  const [importText, setImportText] = useState('');
  const [importedAccount, setImportedAccount] = useState<string | null>(null);
  const [importedSessions, setImportedSessions] = useState<ImportedTradingSession[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingReplacement, setPendingReplacement] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<string | null>(null);
  const [discoveredAccount, setDiscoveredAccount] = useState<string | null>(null);
  const [discoveredSessions, setDiscoveredSessions] = useState<TradingSessionKey[] | null>(null);
  const [discoveryProxy, setDiscoveryProxy] = useState<string | null>(null);
  const [selectedExpiredProxies, setSelectedExpiredProxies] = useState<string[]>([]);
  const [confirmDiscovery, setConfirmDiscovery] = useState(false);
  const [confirmExpiredCleanup, setConfirmExpiredCleanup] = useState(false);

  const recoveryChoices = useMemo(() => {
    const choices = new Map<string, RecoveryChoice>();
    for (const session of recoverySessions ?? []) choices.set(recoveryKey(session), { ...session, label: 'polyperp-web', perpsx: true, source: 'saved' });
    for (const session of importedSessions) {
      const imported = { ...session, accountWallet: importedAccount ?? '', revokedAt: null, source: 'imported' as const };
      if (!choices.has(recoveryKey(imported))) choices.set(recoveryKey(imported), imported);
    }
    if (discoveredAccount) {
      for (const session of discoveredSessions ?? []) {
        const key = recoveryKey({ accountWallet: discoveredAccount, proxy: session.proxy });
        // Live labels take precedence over cached or imported metadata.
        choices.delete(key);
        if (session.perpsx && !session.current && !session.expired && session.proxy.toLowerCase() !== discoveryProxy) {
          choices.set(key, { ...session, accountWallet: discoveredAccount, revokedAt: null, source: 'live' });
        }
      }
    }
    return [...choices.values()].filter((session) => !session.revokedAt && session.label !== 'perpsx-agent');
  }, [importedAccount, importedSessions, recoverySessions, discoveredAccount, discoveredSessions, discoveryProxy]);
  const hasPerpsxRecoveryChoice = recoveryChoices.some((session) => session.perpsx);
  const selectedRecoverySession = recoveryChoices.find((session) => selectedRecovery.includes(recoveryKey(session)));
  const selectedActiveRecovery = selectedRecoverySession && selectedRecoverySession.expiresAt > Date.now() ? [selectedRecoverySession] : [];

  const applyImportedText = (text: string) => {
    try {
      const parsed = parseSessionRecoveryImport(text);
      setImportedAccount(parsed.accountWallet);
      setImportedSessions(parsed.sessions);
      setRecoveryAccount(parsed.accountWallet);
      setRecoverySessions(null);
      const expiredPerpsx = parsed.sessions.find((session) => session.perpsx && session.expired);
      setSelectedRecovery(expiredPerpsx ? [recoveryKey({ accountWallet: parsed.accountWallet, proxy: expiredPerpsx.proxy })] : []);
      setPendingReplacement(false);
      setImportError(null);
      setRecoveryError(null);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not read that session list.');
    }
  };

  const importRecoverySessions = () => applyImportedText(importText);

  const inspectRecoverySessions = useCallback(async () => {
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryStep('Loading sessions PerpsX has saved for your signed-in account…');
    try {
      if (!wallet.address) throw new Error('Sign in with the account owner first. PerpsX cannot load this account’s saved sessions until you are signed in.');
      const registered = await listRegisteredTradingSessions();
      setRecoverySessions(registered);
      setSelectedRecovery([]);
      setRecoveryAccount(registered[0]?.accountWallet.toLowerCase() ?? wallet.address.toLowerCase());
    } catch (err) {
      setRecoveryError(sessionErrorMessage(err, 'Could not load the PerpsX recovery list. Check that you are signed in, then retry. If this keeps failing, the PerpsX session registry is unavailable; no Polymarket session was changed.'));
    } finally {
      setRecoveryStep(null);
      setRecoveryBusy(false);
    }
  }, [wallet.address]);

  const discoverAllPolymarketSessions = async () => {
    setConfirmDiscovery(false);
    // A session-limit toast can come from the earlier automatic restore. It is
    // stale once the user starts the explicit recovery flow and otherwise
    // makes the current wallet-signature prompt look like another failure.
    const toastStore = useToastStore.getState();
    for (const toast of toastStore.toasts) {
      if (toast.kind === 'error' && /trading.session limit|proxy_limit_reached/i.test(toast.message)) {
        toastStore.dismiss(toast.id);
      }
    }
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryStep('Creating an unlabelled recovery proxy and reading the account credential list…');
    try {
      const signingWallet = await ensurePolygonWalletClient();
      const discovered = await discoverPolymarketSessionKeys(signingWallet);
      setSelectedRecovery([]);
      setRecoverySessions(null);
      setImportedSessions([]);
      setDiscoveredAccount(discovered.accountWallet);
      setDiscoveryProxy(discovered.recoveryProxy);
      setDiscoveredSessions(discovered.sessions);
      setSelectedExpiredProxies([]);
      setRecoveryAccount(discovered.accountWallet);
      if (discovered.sessions.length === 0) setRecoveryError('Polymarket returned an empty credential list. No labelled session was deleted. You can retry discovery or register a new PerpsX session.');
    } catch (err) {
      setRecoveryError(discoveryFailureMessage(err));
    } finally {
      setRecoveryStep(null);
      setRecoveryBusy(false);
    }
  };

  const deleteSelectedExpiredSessions = async () => {
    if (!discoveredAccount || !discoveredSessions) return;
    const selected = discoveredSessions.filter((session) => selectedExpiredProxies.includes(session.proxy.toLowerCase())
      && session.expired && session.proxy.toLowerCase() !== discoveryProxy?.toLowerCase());
    if (!selected.length) return;
    setConfirmExpiredCleanup(false);
    setRecoveryBusy(true);
    setRecoveryError(null);
    let deleted = 0;
    const failed: string[] = [];
    try {
      const signingWallet = await ensurePolygonWalletClient();
      const client = await preparePolymarketSessionClient(signingWallet, discoveredAccount);
      if (String(client.account.wallet).toLowerCase() !== discoveredAccount.toLowerCase()) {
        throw new Error('The connected wallet resolved to a different Polymarket account. Reconnect the account that owns these sessions.');
      }
      for (let index = 0; index < selected.length; index += 1) {
        const session = selected[index];
        if (!session) continue;
        setRecoveryStep(`Deleting expired proxy ${index + 1} of ${selected.length}… approve each owner-wallet signature.`);
        try {
          await client.revokePerpsCredentials({ proxy: session.proxy as `0x${string}` });
          deleted += 1;
          if (session.perpsx) {
            await recordTradingSession({ accountWallet: discoveredAccount, proxy: session.proxy, expiresAt: session.expiresAt, action: 'revoked' }).catch(() => {
              console.warn('[perps-session] recovery registry update failed');
            });
          }
        } catch {
          failed.push(...selected.slice(index).map((remaining) => remaining.proxy));
          break;
        }
      }
      setDiscoveredSessions((prior) => (prior ?? []).filter((session) => !selected
        .some((candidate) => candidate.proxy.toLowerCase() === session.proxy.toLowerCase() && !failed.includes(candidate.proxy))));
      setSelectedExpiredProxies(failed);
      setRecoverySessions((prior) => (prior ?? []).map((session) => selected.some((candidate) => candidate.perpsx
        && candidate.proxy.toLowerCase() === session.proxy.toLowerCase() && !failed.includes(candidate.proxy)
        && discoveredAccount.toLowerCase() === session.accountWallet.toLowerCase())
        ? { ...session, revokedAt: Date.now() } : session));
      if (failed.length) setRecoveryError(`${deleted} expired ${deleted === 1 ? 'proxy' : 'proxies'} deleted. ${failed.length} could not be deleted; those entries remain selected so you can retry. No new PerpsX session was created.`);
      else pushToast(`${deleted} expired ${deleted === 1 ? 'proxy' : 'proxies'} deleted. No new session was created yet.`, 'success');
    } catch (err) {
      setRecoveryError(sessionErrorMessage(err, 'Could not delete the selected expired proxies. Any earlier successful deletions remain complete; retry only the entries still listed.'));
    } finally {
      setRecoveryStep(null);
      setRecoveryBusy(false);
    }
  };

  const recoverOnThisDevice = async (registerOnly = false) => {
    if (!recoveryAccount || (!pendingReplacement && !registerOnly && selectedRecovery.length === 0)) return;
    if (getSessionMeta(wallet.address).connected) {
      setRecoveryError('This device has a live trading session. Recovery is paused so it cannot interrupt trading here.');
      setConfirmActiveRecovery(false);
      return;
    }
    setRecoveryBusy(true);
    setRecoveryError(null);
    let revokedInThisAttempt = false;
    try {
      setRecoveryStep('Preparing owner-wallet authorization…');
      const signingWallet = await ensurePolygonWalletClient();
      const client = await preparePolymarketSessionClient(signingWallet, registerOnly ? undefined : recoveryAccount);
      const targetAccount = String(client.account.wallet).toLowerCase();
      if (!registerOnly && targetAccount !== recoveryAccount) throw new Error('The connected wallet resolved to a different Polymarket account. Reconnect the account that owns these sessions.');
      setRecoveryAccount(targetAccount);
      if (!pendingReplacement && !registerOnly) {
        const selected = recoveryChoices.find((session) => selectedRecovery.includes(recoveryKey(session)));
        if (!selected) throw new Error('Select one session to revoke.');
        if (selected.accountWallet.toLowerCase() !== targetAccount) throw new Error('The selected session belongs to a different Polymarket account. Reload the list and select a session for the connected owner account.');
        if (!selected.perpsx && selected.label) throw new Error('PerpsX will not revoke a session labelled for another app.');
        setRecoveryStep('Revoking the selected session…');
        await client.revokePerpsCredentials({ proxy: selected.proxy as `0x${string}` });
        revokedInThisAttempt = true;
        setDiscoveredSessions((prior) => discoveredAccount === targetAccount
          ? prior?.filter((session) => session.proxy.toLowerCase() !== selected.proxy.toLowerCase()) ?? null
          : prior);
        setPendingReplacement(true);
        if (selected.perpsx) void recordTradingSession({ accountWallet: targetAccount, proxy: selected.proxy, expiresAt: selected.expiresAt, action: 'revoked' })
          .catch(() => console.warn('[perps-session] recovery registry update failed'));
        setRecoverySessions((prior) => (prior ?? []).map((session) => session.proxy === selected.proxy
          ? { ...session, revokedAt: Date.now() } : session));
        setImportedSessions((prior) => prior.filter((session) => session.proxy !== selected.proxy));
        setSelectedRecovery([]);
      }
      setRecoveryStep('Registering the replacement session…');
      const opened = await renewPolymarketSession(signingWallet, targetAccount, false);
      void recordTradingSession({ accountWallet: targetAccount, proxy: opened.credentials.proxy, expiresAt: opened.credentials.expiresAt })
        .catch(() => console.warn('[perps-session] recovery registry update failed'));
      upsertAccount(signingWallet.account?.address ?? targetAccount);
      const store = useStore.getState();
      if (store.user && store.token && store.user.walletAddress.toLowerCase() === (signingWallet.account?.address ?? '').toLowerCase()) {
        await store.loginWithWallet({ user: { ...store.user, proxyWalletAddress: opened.credentials.proxy }, token: store.token });
      }
      setRecoverySessions((prior) => [
        ...(prior ?? []).filter((session) => session.proxy !== opened.credentials.proxy),
        { accountWallet: targetAccount, proxy: opened.credentials.proxy, expiresAt: opened.credentials.expiresAt, revokedAt: null },
      ]);
      setSelectedRecovery([]);
      setPendingReplacement(false);
      pushToast(registerOnly ? 'New trading session is ready. Existing sessions were left unchanged.' : 'Old PerpsX session revoked and a new trading session is ready.', 'success');
    } catch (err) {
      setRecoveryError((pendingReplacement || revokedInThisAttempt)
        ? `The old session was revoked, but a new one is not ready yet. Use “Register new session” to retry without revoking another key. ${sessionErrorMessage(err, 'Polymarket did not complete session registration.')}`
        : sessionErrorMessage(err, 'Could not recover your PerpsX trading session'));
    } finally {
      setRecoveryStep(null);
      setRecoveryBusy(false);
    }
  };

  const load = useCallback(async () => {
    setError(false);
    try {
      const currentKeys = await listTradingSessionKeys();
      setKeys(currentKeys);
      const account = getAccountIdentity()?.wallet?.toLowerCase();
      if (account) {
        // A working device can safely backfill its own previously created
        // PerpsX keys, making later recovery possible from another device.
        await Promise.allSettled(currentKeys.filter((key) => key.perpsx).map((key) =>
          recordTradingSession({ accountWallet: account, proxy: key.proxy, expiresAt: key.expiresAt })));
      }
    }
    catch { setError(true); }
  }, []);

  useEffect(() => { if (connected) void load(); else setKeys(null); }, [connected, load]);

  const discoveryPanel = (
    <section className={`space-y-3 rounded-lg border p-3 ${prioritizeFullDiscovery ? 'border-amber-300/30 bg-amber-300/[0.04]' : 'border-border bg-surface'}`} aria-label="Discover Polymarket Perps sessions">
      <div>
        <h4 className="text-xs font-medium text-white">{prioritizeFullDiscovery ? 'First: inspect the full Polymarket session list' : 'Full Polymarket session list'}</h4>
        <p className="mt-1 text-[11px] leading-relaxed text-text-muted">A rejected create request can mean the labelled-proxy limit is full, including expired entries. Sign once to create a short-lived unlabelled recovery proxy and read the full credential list. This proxy replaces the previous unlabelled proxy and does not use a labelled slot. PerpsX will not delete anything until you select an entry and sign the deletion.</p>
      </div>
      {!authenticated && <p className="text-[11px] text-text-muted">Connect the Polymarket account owner first. You will then review the returned addresses, labels and expiry times.</p>}
      <Button size="sm" variant={prioritizeFullDiscovery ? 'primary' : 'secondary'} disabled={!authenticated || !walletReady || recoveryBusy || connected} loading={recoveryBusy} onClick={() => setConfirmDiscovery(true)}>{recoveryBusy ? 'Reading account sessions…' : 'Find all Polymarket sessions'}</Button>
      {discoveredSessions && <div className="space-y-2">
        <p className="text-[11px] text-text-dim">Account {discoveredAccount ? shortAddr(discoveredAccount) : '—'} · {discoveredSessions.length} credential{discoveredSessions.length === 1 ? '' : 's'} returned</p>
        {discoveredSessions.length === 0 ? <p className="rounded-lg border border-border p-3 text-xs text-text-muted">Polymarket returned no credentials. Try registering a new PerpsX session. If Polymarket rejects that too, share the exact stage and HTTP status shown here with support.</p> : <ul className="divide-y divide-border rounded-lg border border-border text-xs">
          {discoveredSessions.map((session) => {
            const recoveryKeyProxy = session.proxy.toLowerCase() === discoveryProxy?.toLowerCase();
            return <li key={session.proxy} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <input type="checkbox" aria-label={`Select expired ${session.label ?? 'unlabelled'} proxy ${shortAddr(session.proxy)} for deletion`} checked={selectedExpiredProxies.includes(session.proxy.toLowerCase())} disabled={!session.expired || recoveryKeyProxy || recoveryBusy || connected} onChange={(event) => setSelectedExpiredProxies((prior) => event.target.checked
                ? [...new Set([...prior, session.proxy.toLowerCase()])]
                : prior.filter((proxy) => proxy !== session.proxy.toLowerCase()))} />
              <span className="min-w-0 flex-1 font-data text-text-muted">{shortAddr(session.proxy)}</span>
              <span className="text-right text-text-dim">{recoveryKeyProxy ? 'Recovery key · unlabelled' : session.label ?? 'Unlabelled'} · {session.expired ? 'expired' : `expires in ${expiresIn(session.expiresAt)}`}</span>
              {session.perpsx && !session.expired && !session.current && !recoveryKeyProxy && discoveredAccount && !pendingReplacement &&
                <Button variant="secondary" size="sm" disabled={connected || recoveryBusy || !authenticated || !walletReady} onClick={() => {
                  setRecoveryAccount(discoveredAccount);
                  setSelectedRecovery([recoveryKey({ accountWallet: discoveredAccount, proxy: session.proxy })]);
                  setConfirmActiveRecovery(true);
                }}>Replace this session</Button>}
            </li>;
          })}
        </ul>}
        {discoveredSessions.length > 0 && <>
          <p className="text-[11px] leading-relaxed text-text-dim">Expired proxies can still count toward the account limit. Select only an expired address you recognize and intend to remove. To free an active PerpsX slot, choose “Replace this session” and review the session address before signing.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" disabled={recoveryBusy || connected} onClick={() => setSelectedExpiredProxies(discoveredSessions.filter((session) => session.expired && session.proxy.toLowerCase() !== discoveryProxy?.toLowerCase()).map((session) => session.proxy.toLowerCase()))}>Select all expired proxies</Button>
            <Button size="sm" variant="danger" disabled={!selectedExpiredProxies.length || recoveryBusy || connected || !walletReady} loading={recoveryBusy} onClick={() => setConfirmExpiredCleanup(true)}>Delete {selectedExpiredProxies.length || ''} selected expired {selectedExpiredProxies.length === 1 ? 'proxy' : 'proxies'}</Button>
          </div>
        </>}
      </div>}
    </section>
  );

  const recoveryPanel = (
    <section className="space-y-3 rounded-[var(--radius-control)] border border-border bg-surface-2 p-3" aria-label="Recover a trading session on this device">
      <div>
        <h3 className="text-sm font-medium text-white">Recover a trading session</h3>
        <p className="mt-1 text-xs leading-relaxed text-text-muted">{prioritizeFullDiscovery
          ? 'The normal session request was rejected. Start by creating the unlabelled recovery proxy to inspect Polymarket’s complete list, including expired proxies. Then remove only a reviewed entry you choose, or try a new PerpsX session if no cleanup is needed.'
          : 'Review saved PerpsX sessions or inspect Polymarket’s full credential list. Choose only a session you intend to remove. Every deletion and replacement requires its own owner-wallet signature.'}</p>
      </div>
      {!authenticated && <div className="flex flex-wrap items-center gap-2"><p className="text-xs text-text-muted">Sign in with the wallet that owns these sessions to review and revoke one.</p><Button size="sm" onClick={() => void login()}>Connect owner wallet</Button></div>}
      {connected && <p role="status" className="text-xs text-text-muted">A live session is open on this device. Recovery is paused here to keep the current trading flow uninterrupted.</p>}
      {recoveryStep && <p role="status" className="text-xs text-text-muted">{recoveryStep}</p>}
      {recoveryError && <p role="alert" className="rounded-lg border border-red/25 bg-red/[0.06] p-3 text-xs leading-relaxed text-red">{recoveryError}</p>}
      {prioritizeFullDiscovery && discoveryPanel}
      <details className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-xs font-medium text-text-muted">Advanced: import a session list you already have</summary>
        <p className="mt-2 text-[11px] leading-relaxed text-text-dim">Use this only if the PerpsX list is empty and you already have a Polymarket session-list response. It is read only in this browser; PerpsX does not upload or save it.</p>
        <label className="mt-3 block text-xs font-medium text-text-muted" htmlFor="perps-session-list">Paste saved Polymarket session list</label>
        <textarea id="perps-session-list" value={importText} onChange={(event) => setImportText(event.target.value)} rows={3} spellCheck={false} autoComplete="off" className="mt-2 w-full resize-y rounded-[var(--radius-control)] border border-border bg-surface px-3 py-2 font-mono text-[11px] text-text-muted outline-none focus:border-brand" placeholder={'{ "address": "0x…", "keys": [{ "proxy": "0x…", "expiry": 1798543917452, "label": "polyperp-web" }] }'} />
        <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-text-muted">Or choose a local JSON/text file<input type="file" accept=".json,.txt,application/json,text/plain" className="max-w-full text-xs file:mr-2 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-2 file:text-xs file:text-white" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (!file) return; if (file.size > 1_000_000) { setImportError('This session list is too large to import.'); return; } void file.text().then((text) => { setImportText(text); applyImportedText(text); }).catch(() => setImportError('Could not read that local file.')); }} /></label>
        <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={!importText.trim()} onClick={importRecoverySessions}><Upload size={14} aria-hidden="true" />Show imported sessions</Button>{importedSessions.length > 0 && <Button size="sm" variant="ghost" onClick={() => { setImportedAccount(null); setImportedSessions([]); setImportText(''); setSelectedRecovery([]); setImportError(null); }}>Clear imported list</Button>}</div>
        <p className="mt-2 text-[11px] leading-relaxed text-text-dim">Only proxy address, expiry and label are used. Other-app sessions cannot be selected.</p>
      </details>
      {importError && <p role="alert" className="text-xs text-red">{importError}</p>}
      {recoverySessions && !hasPerpsxRecoveryChoice && <div className="space-y-2 rounded-lg border border-border bg-surface p-3"><p className="text-xs font-medium text-white">No saved PerpsX sessions found</p><p className="text-xs leading-relaxed text-text-muted">You can try registering a new session without revoking anything. If Polymarket still says the session limit is reached, PerpsX cannot safely revoke an unknown key. Import a session list you already have, or contact Polymarket support to identify the old session.</p></div>}
      {recoveryChoices.some((choice) => choice.source !== 'live') && <ul className="divide-y divide-border rounded-[var(--radius-control)] border border-border text-xs">
        {recoveryChoices.filter((choice) => choice.source !== 'live').map((session) => {
          const expired = session.expiresAt <= Date.now();
          return <li key={recoveryKey(session)} className="flex items-center gap-3 px-3 py-2">
            <input aria-label={`Select ${session.perpsx ? 'PerpsX' : 'unlabeled'} session ${shortAddr(session.proxy)} for account ${shortAddr(session.accountWallet)} to revoke`} type="radio" name="recovery-session" checked={selectedRecovery.includes(recoveryKey(session))} disabled={recoveryBusy || connected || (!!session.label && !session.perpsx)} onChange={() => { setSelectedRecovery([recoveryKey(session)]); setRecoveryAccount(session.accountWallet.toLowerCase()); }} />
            <span className="min-w-0 flex-1 font-data text-text-muted">{shortAddr(session.proxy)}</span>
            <span className="text-right text-text-dim">{session.perpsx ? 'PerpsX' : session.label ? session.label : 'Unknown app'} · {shortAddr(session.accountWallet)} · {expired ? 'expired' : `expires in ${expiresIn(session.expiresAt)}`}</span>
          </li>;
        })}
      </ul>}
      {!prioritizeFullDiscovery && discoveryPanel}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={!authenticated || recoveryBusy || connected} loading={recoveryBusy} onClick={() => void inspectRecoverySessions()}>
          {recoverySessions ? 'Refresh PerpsX-saved sessions' : 'Check PerpsX-saved sessions'}
        </Button>
      {pendingReplacement && <Button size="sm" variant="primary" disabled={recoveryBusy || !walletReady || connected || !authenticated} loading={recoveryBusy} onClick={() => void recoverOnThisDevice()}>Register new session</Button>}
      {!pendingReplacement && recoveryAccount && <Button size="sm" variant="secondary" disabled={recoveryBusy || !walletReady || connected || !authenticated} loading={recoveryBusy} onClick={() => void recoverOnThisDevice(true)}>Register without revoking</Button>}
        {!pendingReplacement && selectedRecoverySession && selectedRecoverySession.source !== 'live' && <Button size="sm" variant="danger" disabled={recoveryBusy || !walletReady || connected || !authenticated} loading={recoveryBusy} onClick={() => selectedActiveRecovery.length || !selectedRecoverySession.perpsx ? setConfirmActiveRecovery(true) : void recoverOnThisDevice()}>
          {selectedActiveRecovery.length || !selectedRecoverySession.perpsx ? 'Review selected session' : 'Revoke expired session and register new'}
        </Button>}
      </div>
      <p className="text-[11px] leading-relaxed text-text-dim">Only one session is revoked per recovery. Revoking an active session signs out that device and can interrupt order management there. The selected session and new session each require an owner-wallet signature. Open positions and funds are not moved.</p>
      <Dialog open={confirmActiveRecovery} onClose={() => setConfirmActiveRecovery(false)} title={selectedRecoverySession?.perpsx ? 'Revoke this active PerpsX session?' : 'Revoke this unknown session?'} size="sm" footer={
        <DialogActions onCancel={() => setConfirmActiveRecovery(false)} onConfirm={() => { setConfirmActiveRecovery(false); void recoverOnThisDevice(); }} confirmLabel="Revoke selected session and register new" confirmVariant="danger" loading={recoveryBusy} />
      }>
        <p className="text-sm leading-relaxed text-text-muted">{selectedRecoverySession?.perpsx ? 'This immediately disables the selected active PerpsX session on its device. That device may lose the ability to send or manage orders until it approves a new session.' : 'This entry has no PerpsX label, so its app is unknown. Revoking it could sign out another app. Only continue if you recognize this proxy address as a PerpsX session.'} The selected device’s open positions remain at Polymarket; this does not close them or move funds.</p>
        {selectedRecoverySession && <p className="mt-4 rounded-lg border border-border p-3 break-all font-mono text-xs text-text-muted">Account {selectedRecoverySession.accountWallet}<br />Session {selectedRecoverySession.proxy} · {selectedRecoverySession.label ?? 'unlabeled'} · {selectedRecoverySession.expiresAt <= Date.now() ? 'expired' : `expires in ${expiresIn(selectedRecoverySession.expiresAt)}`}</p>}
      </Dialog>
      <Dialog open={confirmDiscovery} onClose={() => setConfirmDiscovery(false)} title="Create an unlabelled recovery proxy?" size="sm" footer={
        <DialogActions onCancel={() => setConfirmDiscovery(false)} onConfirm={() => void discoverAllPolymarketSessions()} confirmLabel="Sign and find sessions" loading={recoveryBusy} />
      }>
        <p className="text-sm leading-relaxed text-text-muted">Your wallet may call this an “Unknown Signature Type.” This is Polymarket’s CreateProxy typed-data request; check that the wallet shows Polygon and the addr, exp, salt and ts fields. It creates an unlabelled recovery proxy so PerpsX can fetch every session and expiry. It does not move funds, place a trade or revoke a session. PerpsX does not save its secret. The new unlabelled proxy replaces any previous unlabelled one and does not use one of the 10 labelled slots.</p>
      </Dialog>
      <Dialog open={confirmExpiredCleanup} onClose={() => setConfirmExpiredCleanup(false)} title={`Delete ${selectedExpiredProxies.length} expired ${selectedExpiredProxies.length === 1 ? 'proxy' : 'proxies'}?`} size="sm" footer={
        <DialogActions onCancel={() => setConfirmExpiredCleanup(false)} onConfirm={() => void deleteSelectedExpiredSessions()} confirmLabel="Delete selected expired proxies" confirmVariant="danger" loading={recoveryBusy} />
      }>
        <p className="text-sm leading-relaxed text-text-muted">Only the expired proxy addresses you selected will be deleted. Each deletion requires an owner-wallet signature. A proxy may belong to another app if its label says so; deleting it can affect that app. Open positions and funds are not moved. PerpsX will not create a new trading session until you choose the registration action.</p>
      </Dialog>
    </section>
  );

  if (recoveryOnly && connected) return <div role="status" className="mt-3 space-y-2 text-sm">
    <p>Trading session connected.</p>
    <Link href="/markets" className="underline">Continue to markets</Link>
  </div>;
  if (recoveryOnly) return <div className="mt-3">{recoveryPanel}</div>;

  if (!connected) {
    return <div className="space-y-3">{recoveryPanel}<p className="text-xs text-text-dim">Use “Find all Polymarket sessions” to review sessions from other devices.</p></div>;
  }

  const others = keys ? otherSessionKeys(keys) : [];
  const external = keys?.filter((k) => !k.perpsx && !k.current && !k.expired).length ?? 0;
  const currentSession = keys?.find((k) => k.current);

  const signOutOthers = async () => {
    setConfirmRevokeOthers(false);
    setProgress(`Approve in your wallet (0 of ${others.length})`);
    try {
      const { revoked, failed } = await revokeOtherTradingSessions((done, total) => setProgress(`Approve in your wallet (${done} of ${total})`));
      pushToast(
        failed ? `Signed out ${revoked} of ${revoked + failed} sessions. Try again for the rest.` : `Signed out ${revoked} other session${revoked === 1 ? '' : 's'}.`,
        failed ? 'error' : 'success',
      );
    } catch (err) {
      pushToast(sessionErrorMessage(err, 'Could not sign out other sessions'), 'error');
    } finally {
      setProgress(null);
      void load();
    }
  };

  const revokeThisBrowser = async () => {
    setProgress('Revoking this browser’s trading access…');
    try {
      const revoked = await revokePolymarketSession();
      if (!revoked) {
        pushToast('Polymarket did not confirm revocation. Your current session remains available.', 'error');
        return;
      }
      await setStoredCredentials(null);
      await closePolymarketSession();
      await privyLogout();
      logoutApp();
      pushToast('This browser’s trading access was revoked. Sign-in will ask you to approve a new session.', 'success');
    } catch (err) {
      pushToast(sessionErrorMessage(err, 'Could not revoke this browser’s trading access'), 'error');
    } finally {
      setProgress(null);
      setConfirmRevoke(false);
    }
  };

  return (
    <div className="space-y-3">
      {recoveryPanel}
      <p className="text-xs leading-relaxed text-text-muted">
        This browser’s trading key is encrypted in this device’s browser storage and remains valid for up to 7 days. Signing out of PerpsX keeps the encrypted key here so you can sign back in without approving another session. It does not sync to another device or site address. Use “Revoke this browser” before leaving a shared device; revocation ends this key at Polymarket. Your positions and funds are not affected.
      </p>
      {error && <p className="text-xs text-red">Could not load your sessions from Polymarket.</p>}
      {keys && (
        <ul className="divide-y divide-border rounded-[var(--radius-control)] border border-border text-xs">
          {keys.filter((k) => k.perpsx || k.current).map((k) => (
            <li key={k.proxy} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="font-data text-text-muted">{shortAddr(k.proxy)}{k.current && <span className="ml-2 font-sans text-white">This browser</span>}</span>
              <span className="text-text-dim">{k.expired ? 'expired' : `expires in ${expiresIn(k.expiresAt)}`}</span>
            </li>
          ))}
        </ul>
      )}
      {external > 0 && <p className="text-xs text-text-dim">{external} active session{external === 1 ? '' : 's'} belong to Polymarket or another app. PerpsX will not revoke them.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={!others.length || !!progress} loading={!!progress} onClick={() => setConfirmRevokeOthers(true)}>
          <LogOut aria-hidden="true" size={14} />{others.length ? `Review ${others.length} other PerpsX session${others.length === 1 ? '' : 's'}` : 'No other PerpsX sessions'}
        </Button>
        <Button size="sm" variant="ghost" disabled={!!progress} onClick={() => void load()} aria-label="Refresh sessions"><RefreshCw aria-hidden="true" size={14} /></Button>
        <Button size="sm" variant="secondary" disabled={!currentSession || !!progress} onClick={() => setConfirmRevoke(true)}>
          <ShieldOff aria-hidden="true" size={14} />Revoke this browser
        </Button>
      </div>
      {confirmRevoke && (
        <div role="group" aria-label="Confirm session revocation" className="rounded-[var(--radius-control)] border border-red/25 bg-red/[0.06] p-3">
          <p className="text-xs leading-relaxed text-text-muted">This immediately disables this browser’s trading key and signs you out. Your next sign-in will need a new wallet approval.</p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="danger" loading={!!progress} disabled={!!progress} onClick={() => void revokeThisBrowser()}>Revoke access</Button>
            <Button size="sm" variant="ghost" disabled={!!progress} onClick={() => setConfirmRevoke(false)}>Keep session</Button>
          </div>
        </div>
      )}
      <Dialog open={confirmRevokeOthers} onClose={() => setConfirmRevokeOthers(false)} title="Sign out other PerpsX sessions" size="sm" footer={
        <DialogActions
          onCancel={() => setConfirmRevokeOthers(false)}
          onConfirm={() => void signOutOthers()}
          confirmLabel={`Revoke ${others.length} session${others.length === 1 ? '' : 's'}`}
          confirmVariant="danger"
          loading={!!progress}
        />
      }>
        <p className="text-sm leading-relaxed text-text-muted">This revokes {others.length} PerpsX browser session{others.length === 1 ? '' : 's'} on other devices. Review the addresses below before continuing. Each revocation requires a wallet signature. Polymarket, other app, and agent sessions are not included.</p>
        <ul className="mt-4 divide-y divide-border rounded-[var(--radius-control)] border border-border text-xs">
          {others.map((key) => <li key={key.proxy} className="flex items-center justify-between gap-3 px-3 py-2"><span className="font-data text-text-muted">{shortAddr(key.proxy)}</span><span className="text-text-dim">{key.expired ? 'expired' : `expires in ${expiresIn(key.expiresAt)}`}</span></li>)}
        </ul>
        <p className="mt-3 text-xs text-text-dim">Revoking session access does not close positions or move funds. A signed-out device must approve a new session before trading again.</p>
      </Dialog>
      {progress && <p className="text-xs text-text-muted" aria-live="polite">{progress}. Each one needs a signature.</p>}
    </div>
  );
}
