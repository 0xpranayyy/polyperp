'use client';

import { useEffect, useState } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { ArrowRight, ArrowUpRight, CircleCheck, KeyRound, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button, Card, Input } from '@/components/ui';
import { BrandMark } from '@/components/brand/logo';
import { setBetaClientStatus } from '@/lib/beta-client';

type State = 'loading' | 'signed_out' | 'needs_invite' | 'active' | 'recovery' | 'error';
const MESSAGES: Record<string, string> = {
  invite_invalid: 'That invite code is not valid. Check the code and try again.',
  invite_expired: 'That invite has expired. Ask the person who sent it for a current code.',
  invite_disabled: 'That invite has been disabled. Ask the PerpsX team for help.',
  invite_exhausted: 'That invite has reached its use limit. Ask for another code.',
  access_revoked: 'This PerpsX account has been revoked. You can still withdraw funds and reduce open positions.',
  beta_unavailable: 'Beta access could not be checked. Try again shortly.',
  rate_limited: 'Too many attempts. Wait a few minutes before trying again.',
};

export default function InvitePage() {
  const { authenticated, ready, login } = usePrivy();
  const [state, setState] = useState<State>('loading');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCode(new URLSearchParams(window.location.search).get('code') ?? '');
  }, []);

  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(() => {
      setState((current) => current === 'loading' ? 'error' : current);
      setMessage(MESSAGES.beta_unavailable);
    }, 12_000);
    return () => window.clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    if (!authenticated) {
      setState('signed_out');
      setBetaClientStatus('invite_required');
      return;
    }
    let live = true;
    const check = async () => {
      try {
        let response: Response | null = null;
        let data: { error?: string; entitled?: boolean; recoveryOnly?: boolean; inviteRequired?: boolean; revoked?: boolean; referral?: { allowance: number; used: number; remaining: number; code: string | null } } = {};
        for (let attempt = 0; attempt < 10; attempt += 1) {
          response = await fetch('/api/beta/me', { credentials: 'same-origin', cache: 'no-store' });
          data = await response.json().catch(() => ({}));
          if (response.status !== 401 || !live) break;
          await new Promise((resolve) => window.setTimeout(resolve, 500));
        }
        if (!live || !response) return;
        if (response.status === 401) throw new Error('beta_unavailable');
        if (!response.ok) throw new Error(data.error ?? 'beta_unavailable');
        if (data.entitled) {
          setBetaClientStatus('active');
          setState('active');
          setMessage('Your PerpsX beta access is active.');
        } else if (data.inviteRequired && !data.revoked) {
          setBetaClientStatus('recovery_only');
          setState('needs_invite');
          setMessage('Your account is in recovery mode until an invite is redeemed. You can still withdraw funds and reduce existing exposure.');
        } else if (data.recoveryOnly) {
          setBetaClientStatus('recovery_only');
          setState('recovery');
          setMessage(MESSAGES.access_revoked);
        } else {
          setBetaClientStatus('invite_required');
          setState('needs_invite');
        }
      } catch (error) {
        if (!live) return;
        setBetaClientStatus('error');
        setState('error');
        setMessage(MESSAGES[error instanceof Error ? error.message : ''] ?? 'Beta access could not be checked. Try again shortly.');
      }
    };
    void check();
    return () => { live = false; };
  }, [authenticated, ready]);

  useEffect(() => {
    const queryError = new URLSearchParams(window.location.search).get('error');
    if (queryError === 'beta_unavailable') setMessage(MESSAGES.beta_unavailable);
  }, []);

  useEffect(() => {
    if (state !== 'active') return;
    window.location.assign('/trade/6');
  }, [state]);

  const redeem = async () => {
    if (!code.trim()) { setMessage('Enter the invite code you received.'); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/beta/redeem', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'beta_unavailable');
      setBetaClientStatus('active');
      setState('active');
      setMessage('Invite accepted. Opening PerpsX…');
    } catch (error) {
      const key = error instanceof Error ? error.message : '';
      setMessage(MESSAGES[key] ?? 'Could not redeem this invite. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <main className="relative isolate min-h-[calc(100svh-5rem)] overflow-hidden px-4 py-8 sm:px-6 sm:py-10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_14%_32%,rgba(190,255,35,0.12),transparent_39%),radial-gradient(ellipse_at_88%_68%,rgba(112,139,62,0.08),transparent_34%)]" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 opacity-[0.11] [background-image:linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:linear-gradient(to_bottom,transparent,black_16%,black_84%,transparent)]" />
      <div className="mx-auto grid min-h-[min(680px,calc(100svh-7rem))] max-w-6xl items-center gap-7 sm:grid-cols-[minmax(0,1fr)_minmax(280px,0.9fr)] sm:gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)] lg:gap-14">
        <section className="mx-auto w-full max-w-xl sm:mx-0">
          <div className="mb-7 flex flex-col items-start gap-4 sm:mb-8">
            <BrandMark size="sm" />
            <div className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/[0.06] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-brand">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-brand shadow-[0_0_10px_rgba(190,255,35,.65)]" />Private beta · Invite access
            </div>
          </div>
          <h1 className="max-w-[12ch] text-balance text-[2.4rem] font-semibold leading-[0.99] tracking-[-0.055em] text-white sm:text-[2.7rem] lg:text-[3.55rem]">
            Perpetual markets. One workspace.
          </h1>
          <p className="mt-4 max-w-lg text-[15px] leading-6 text-text-muted sm:mt-5 sm:text-base sm:leading-7">
            Trade crypto, equities, indices and commodities through Polymarket Perps.
          </p>
          <ul aria-label="Available market categories" className="mt-6 flex flex-wrap gap-2">
            {['Crypto', 'Equities', 'Indices', 'Commodities'].map((asset) => (
              <li key={asset} className="rounded-full border border-white/[0.09] bg-white/[0.025] px-3 py-1.5 text-[11px] font-medium text-white/70">{asset}</li>
            ))}
          </ul>
          <div className="mt-7 grid max-w-lg grid-cols-2 border-y border-white/[0.09] py-3.5 sm:mt-8">
            <div className="pr-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim">Access</p>
              <p className="mt-1.5 text-sm font-medium text-white">Invite only</p>
            </div>
            <div className="border-l border-white/[0.09] pl-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim">Venue</p>
              <p className="mt-1.5 text-sm font-medium text-white">Polymarket Perps</p>
            </div>
          </div>
        </section>

        <Card className="relative mx-auto w-full max-w-[480px] overflow-hidden !rounded-[1.5rem] !border-white/[0.1] !bg-[#0d0e0b]/95 !p-0 shadow-[0_30px_100px_-48px_rgba(0,0,0,.95),0_0_60px_-40px_rgba(190,255,35,.18)]">
          <div aria-hidden="true" className="h-px w-full bg-gradient-to-r from-transparent via-brand/70 to-transparent" />
          <div className="space-y-5 p-5 sm:space-y-6 sm:p-6 lg:space-y-7 lg:p-8">
            <div className="flex items-start justify-between gap-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-brand/20 bg-brand/[0.08] text-brand">
                {state === 'active' ? <CircleCheck size={19} aria-hidden="true" /> : <KeyRound size={19} aria-hidden="true" />}
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.025] px-2.5 py-1 text-[10px] font-medium text-text-muted">
                <ShieldCheck size={12} aria-hidden="true" className="text-brand" />Secure access
              </span>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brand">PerpsX beta</p>
              <h2 className="mt-2 text-[1.55rem] font-semibold leading-tight tracking-[-0.04em] text-white sm:text-[1.8rem]">
                {state === 'recovery' ? 'Account recovery' : state === 'active' ? 'Access confirmed' : 'Access by invitation'}
              </h2>
              <p className="mt-2 text-[13px] leading-5 text-text-muted sm:text-sm sm:leading-6">
                {state === 'signed_out' ? 'Connect your wallet to check access or enter your invite code.' : 'Sign in, then enter the private invite code shared with you.'}
              </p>
            </div>

            <div className="min-h-[112px]">
              {state === 'signed_out' && <Button className="w-full justify-center" onClick={() => login()}>Connect wallet <ArrowUpRight size={15} aria-hidden="true" /></Button>}
              {state === 'loading' && (
                <div role="status" className="flex min-h-[112px] items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4">
                  <LoaderCircle className="animate-spin text-brand" size={17} aria-hidden="true" />
                  <span className="text-sm text-text-muted">Checking your access…</span>
                </div>
              )}
              {state === 'needs_invite' && (
                <div className="space-y-3">
                  <Input label="Invite code" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Enter your private code" onKeyDown={(event) => { if (event.key === 'Enter') void redeem(); }} />
                  <Button className="w-full justify-center" loading={busy} onClick={() => void redeem()}>Redeem invite <ArrowRight size={15} aria-hidden="true" /></Button>
                </div>
              )}
              {state === 'recovery' && <Button asChild className="w-full justify-center"><a href="/beta/recovery">Open account recovery <ArrowRight size={15} aria-hidden="true" /></a></Button>}
              {state === 'error' && <Button variant="secondary" className="w-full justify-center" onClick={() => window.location.reload()}>Check again <ArrowRight size={15} aria-hidden="true" /></Button>}
              {message && <p role="status" aria-live="polite" className={`mt-3 rounded-xl border px-3.5 py-3 text-sm leading-5 ${state === 'error' || state === 'recovery' ? 'border-amber-300/20 bg-amber-300/[0.05] text-amber-100/80' : 'border-white/[0.08] bg-white/[0.025] text-text-muted'}`}>{message}</p>}
            </div>

            <div className="border-t border-white/[0.08] pt-4">
              <p className="text-xs leading-5 text-text-dim">Don’t have a code? Ask the person who invited you. Access is currently limited to invited users.</p>
            </div>
          </div>
        </Card>
      </div>
    </main>
  );
}
