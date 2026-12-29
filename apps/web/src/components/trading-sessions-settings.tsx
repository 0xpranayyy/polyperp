'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogOut, RefreshCw, ShieldOff } from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import { useStore } from '@/lib/store';
import { useTradingSession } from '@/hooks/use-trading-session';
import { closePolymarketSession, getAccountIdentity, getSessionMeta, listTradingSessionKeys, otherSessionKeys, preparePolymarketSessionClient, renewPolymarketSession, revokeOtherTradingSessions, revokePolymarketSession, setStoredCredentials, type TradingSessionKey } from '@/lib/polymarket/session';
import { sessionErrorMessage } from '@/lib/polymarket/session-errors';
import { listRegisteredTradingSessions, recordTradingSession, type RegisteredTradingSession } from '@/lib/polymarket/session-registry';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { upsertAccount } from '@/lib/accounts';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const DAY_MS = 24 * 60 * 60 * 1000;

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
export function TradingSessionsSettings({ recoveryOnly = false }: { recoveryOnly?: boolean } = {}) {
  const { connected } = useTradingSession();
  const wallet = usePolymarketWalletClient();
  const { authenticated, walletReady, ensurePolygonWalletClient } = wallet;
  const { logout: privyLogout } = usePrivy();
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

  const activeRecoverySessions = useMemo(
    () => (recoverySessions ?? []).filter((session) => !session.revokedAt),
    [recoverySessions],
  );
  const selectedActiveRecovery = activeRecoverySessions.filter((session) =>
    selectedRecovery.includes(session.proxy) && session.expiresAt > Date.now());

  const inspectRecoverySessions = useCallback(async () => {
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      const signingWallet = await ensurePolygonWalletClient();
      const client = await preparePolymarketSessionClient(signingWallet);
      const account = String(client.account.wallet).toLowerCase();
      const registered = await listRegisteredTradingSessions(account);
      setRecoveryAccount(account);
      setRecoverySessions(registered);
      setSelectedRecovery(registered.filter((session) => !session.revokedAt && session.expiresAt <= Date.now()).map((session) => session.proxy));
    } catch (err) {
      setRecoveryError(sessionErrorMessage(err, 'Could not check your saved PerpsX sessions'));
    } finally {
      setRecoveryBusy(false);
    }
  }, [ensurePolygonWalletClient]);

  const recoverOnThisDevice = async () => {
    if (!recoveryAccount || selectedRecovery.length === 0) return;
    if (getSessionMeta(wallet.address).connected) {
      setRecoveryError('This device has a live trading session. Recovery is paused so it cannot interrupt trading here.');
      setConfirmActiveRecovery(false);
      return;
    }
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      const signingWallet = await ensurePolygonWalletClient();
      const client = await preparePolymarketSessionClient(signingWallet, recoveryAccount);
      if (String(client.account.wallet).toLowerCase() !== recoveryAccount) throw new Error('The connected wallet resolved to a different Polymarket account. Reconnect the account that owns these sessions.');
      const selected = activeRecoverySessions.filter((session) => selectedRecovery.includes(session.proxy));
      if (selected.length === 0) throw new Error('Select at least one PerpsX session to revoke.');
      for (const session of selected) {
        await client.revokePerpsCredentials({ proxy: session.proxy as `0x${string}` });
        void recordTradingSession({ accountWallet: recoveryAccount, proxy: session.proxy, expiresAt: session.expiresAt, action: 'revoked' })
          .catch(() => console.warn('[perps-session] recovery registry update failed'));
      }
      const opened = await renewPolymarketSession(signingWallet, recoveryAccount);
      void recordTradingSession({ accountWallet: recoveryAccount, proxy: opened.credentials.proxy, expiresAt: opened.credentials.expiresAt })
        .catch(() => console.warn('[perps-session] recovery registry update failed'));
      upsertAccount(signingWallet.account?.address ?? recoveryAccount);
      const store = useStore.getState();
      if (store.user && store.token && store.user.walletAddress.toLowerCase() === (signingWallet.account?.address ?? '').toLowerCase()) {
        await store.loginWithWallet({ user: { ...store.user, proxyWalletAddress: opened.credentials.proxy }, token: store.token });
      }
      setRecoverySessions((prior) => [
        ...(prior ?? []).map((session) => selectedRecovery.includes(session.proxy)
          ? { ...session, revokedAt: Date.now() } : session),
        { proxy: opened.credentials.proxy, expiresAt: opened.credentials.expiresAt, revokedAt: null },
      ]);
      setSelectedRecovery([]);
      pushToast('Old PerpsX session revoked and a new trading session is ready.', 'success');
    } catch (err) {
      setRecoveryError(sessionErrorMessage(err, 'Could not recover your PerpsX trading session'));
    } finally {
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

  const recoveryPanel = authenticated && (
    <section className="space-y-3 rounded-[var(--radius-control)] border border-border bg-surface-2 p-3" aria-label="Recover a trading session on this device">
      <div>
        <h3 className="text-sm font-medium text-white">Recover on this device</h3>
        <p className="mt-1 text-xs leading-relaxed text-text-muted">If this device has no working PerpsX session, connect the account owner, review saved PerpsX session addresses, sign to revoke the selected ones, then approve a new 7-day session. Other apps’ sessions are not listed or touched.</p>
      </div>
      {connected && <p role="status" className="text-xs text-text-muted">A live session is open on this device. Recovery is paused here to keep the current trading flow uninterrupted.</p>}
      {recoveryError && <p role="alert" className="text-xs text-red">{recoveryError}</p>}
      {recoverySessions && activeRecoverySessions.length === 0 && <p className="text-xs text-text-dim">No PerpsX session addresses are saved for this account yet. An older session can be added to recovery from a device that still has a working PerpsX session.</p>}
      {recoverySessions && activeRecoverySessions.length > 0 && <ul className="divide-y divide-border rounded-[var(--radius-control)] border border-border text-xs">
        {activeRecoverySessions.map((session) => {
          const expired = session.expiresAt <= Date.now();
          return <li key={session.proxy} className="flex items-center gap-3 px-3 py-2">
            <input aria-label={`Select PerpsX session ${shortAddr(session.proxy)} to revoke`} type="checkbox" checked={selectedRecovery.includes(session.proxy)} disabled={recoveryBusy || connected} onChange={(event) => setSelectedRecovery((prior) => event.target.checked ? [...prior, session.proxy] : prior.filter((proxy) => proxy !== session.proxy))} />
            <span className="min-w-0 flex-1 font-data text-text-muted">{shortAddr(session.proxy)}</span>
            <span className="text-text-dim">{expired ? 'expired' : `expires in ${expiresIn(session.expiresAt)}`}</span>
          </li>;
        })}
      </ul>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={!walletReady || recoveryBusy || connected} loading={recoveryBusy} onClick={() => void inspectRecoverySessions()}>
          {recoverySessions ? 'Refresh saved sessions' : 'Check saved sessions'}
        </Button>
        {selectedRecovery.length > 0 && <Button size="sm" variant="danger" disabled={recoveryBusy || !walletReady || connected} loading={recoveryBusy} onClick={() => selectedActiveRecovery.length ? setConfirmActiveRecovery(true) : void recoverOnThisDevice()}>
          {selectedActiveRecovery.length ? `Review ${selectedActiveRecovery.length} active session${selectedActiveRecovery.length === 1 ? '' : 's'}` : `Revoke ${selectedRecovery.length} expired session${selectedRecovery.length === 1 ? '' : 's'} and register new`}
        </Button>}
      </div>
      <p className="text-[11px] leading-relaxed text-text-dim">Expired keys are selected first. Revoking an active key will sign out that PerpsX device immediately and may interrupt order management there; it requires a separate confirmation. Every revocation and the new session require an owner-wallet signature. Open positions and funds are not moved.</p>
      <Dialog open={confirmActiveRecovery} onClose={() => setConfirmActiveRecovery(false)} title="Revoke an active PerpsX session?" size="sm" footer={
        <DialogActions onCancel={() => setConfirmActiveRecovery(false)} onConfirm={() => { setConfirmActiveRecovery(false); void recoverOnThisDevice(); }} confirmLabel={`Revoke ${selectedActiveRecovery.length} active session${selectedActiveRecovery.length === 1 ? '' : 's'}`} confirmVariant="danger" loading={recoveryBusy} />
      }>
        <p className="text-sm leading-relaxed text-text-muted">This action immediately disables the selected active session on another device. If that device is trading, it will lose the ability to send or manage orders until it approves a new session. The selected device’s open positions remain at Polymarket; this does not close them or move funds.</p>
        <ul className="mt-4 divide-y divide-border rounded-[var(--radius-control)] border border-border text-xs">
          {selectedActiveRecovery.map((session) => <li key={session.proxy} className="flex items-center justify-between gap-3 px-3 py-2"><span className="font-data text-text-muted">{shortAddr(session.proxy)}</span><span className="text-text-dim">expires in {expiresIn(session.expiresAt)}</span></li>)}
        </ul>
      </Dialog>
    </section>
  );

  if (recoveryOnly) return recoveryPanel ? <div className="mt-3">{recoveryPanel}</div> : null;

  if (!connected) {
    return <div className="space-y-3">{recoveryPanel}<p className="text-xs text-text-dim">Connect your wallet to view the full Polymarket session list on this device.</p></div>;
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
