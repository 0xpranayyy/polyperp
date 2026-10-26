'use client';

import { useCallback, useEffect, useState } from 'react';
import { LogOut, RefreshCw, ShieldOff } from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import { useStore } from '@/lib/store';
import { useTradingSession } from '@/hooks/use-trading-session';
import { closePolymarketSession, listTradingSessionKeys, otherSessionKeys, revokeOtherTradingSessions, revokePolymarketSession, setStoredCredentials, type TradingSessionKey } from '@/lib/polymarket/session';
import { sessionErrorMessage } from '@/lib/polymarket/session-errors';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';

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
export function TradingSessionsSettings() {
  const { connected } = useTradingSession();
  const { logout: privyLogout } = usePrivy();
  const logoutApp = useStore((s) => s.logout);
  const [keys, setKeys] = useState<TradingSessionKey[] | null>(null);
  const [error, setError] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try { setKeys(await listTradingSessionKeys()); }
    catch { setError(true); }
  }, []);

  useEffect(() => { if (connected) void load(); else setKeys(null); }, [connected, load]);

  if (!connected) {
    return <p className="text-xs text-text-dim">Connect your wallet to see the browsers and devices signed in to trade with it.</p>;
  }

  const others = keys ? otherSessionKeys(keys) : [];
  const external = keys?.filter((k) => !k.perpsx && !k.current && !k.expired).length ?? 0;
  const currentSession = keys?.find((k) => k.current);

  const signOutOthers = async () => {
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
      <p className="text-xs leading-relaxed text-text-muted">
        This browser’s trading key is encrypted in this device’s browser storage and remains valid for up to 7 days. Signing out of PerpsX keeps the encrypted key here so you can sign back in without approving another session. It does not sync to another device or site address. Use “Revoke this browser” before leaving a shared device; revocation ends this key at Polymarket. Your positions and funds are not affected.
      </p>
      {error && <p className="text-xs text-red">Could not load your sessions from Polymarket.</p>}
      {keys && (
        <ul className="divide-y divide-border rounded-[var(--radius-control)] border border-border text-xs">
          {keys.filter((k) => k.perpsx || k.current || k.expired).map((k) => (
            <li key={k.proxy} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="font-data text-text-muted">{shortAddr(k.proxy)}{k.current && <span className="ml-2 font-sans text-white">This browser</span>}</span>
              <span className="text-text-dim">{k.expired ? 'expired' : `expires in ${expiresIn(k.expiresAt)}`}</span>
            </li>
          ))}
        </ul>
      )}
      {external > 0 && <p className="text-xs text-text-dim">{external} more from polymarket.com or other apps. Those are left signed in.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={!others.length} loading={!!progress} onClick={() => void signOutOthers()}>
          <LogOut aria-hidden="true" size={14} />{others.length ? `Sign out ${others.length} other session${others.length === 1 ? '' : 's'}` : 'No other sessions'}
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
      {progress && <p className="text-xs text-text-muted" aria-live="polite">{progress}. Each one needs a signature.</p>}
    </div>
  );
}
