'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import { emailApi, type EmailPrefs, type EmailStatus } from '@/lib/email-client';
import { useCloudSync } from '@/lib/cloud-sync';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { pushToast } from '@/lib/toast-store';
import { Button, Input } from '@/components/ui';

const DEFAULT: EmailPrefs = { priceAlerts: true, liquidation: true, product: false };
const TOGGLES: { key: keyof EmailPrefs; label: string; desc: string }[] = [
  { key: 'priceAlerts', label: 'Price alerts', desc: 'When an alert you set triggers, even if PerpsX is closed' },
  { key: 'liquidation', label: 'Liquidation warnings', desc: 'When a position gets close to liquidation (sent while PerpsX is open on a device)' },
  { key: 'product', label: 'Product news', desc: 'New features, a few times a month at most' },
];

/** Settings → Alerts: add, verify and manage the notification email. */
export function EmailSettings() {
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [email, setEmail] = useState('');
  const [prefs, setPrefs] = useState<EmailPrefs>(DEFAULT);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const { walletClient, address } = usePolymarketWalletClient();

  const load = useCallback(async () => {
    try {
      const s = await emailApi.status();
      setStatus(s);
      if (s.prefs) setPrefs(s.prefs);
    } catch { setStatus({ enabled: false }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Result of the confirmation link (/api/email/verify redirects here).
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get('email');
    if (!r) return;
    pushToast(r === 'verified' ? 'Email confirmed. Alerts will arrive by email.' : r === 'invalid' ? 'That link has expired or was already used. Send a new one.' : 'Email is not available right now.', r === 'verified' ? 'success' : 'error');
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  useEffect(() => {
    if (!status?.resendAt || status.resendAt < Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [status?.resendAt]);

  const run = async (label: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(label);
    try { await fn(); if (done) pushToast(done, 'success'); await load(); }
    catch (e) { pushToast(e instanceof Error ? e.message : 'Something went wrong', 'error'); }
    finally { setBusy(null); }
  };

  if (!status) return <p className="text-xs text-text-dim">Checking email settings…</p>;
  if (!status.enabled) return <p className="text-xs text-text-muted">Email alerts are not available on this deployment yet.</p>;

  if (!status.signedIn) {
    return (
      <div className="space-y-2">
        <p className="text-xs leading-relaxed text-text-muted">Get price alerts and liquidation warnings by email. Sign in with your wallet first (one signature, no transaction).</p>
        <Button size="sm" loading={busy === 'signin'} disabled={!walletClient || !address}
          onClick={() => void run('signin', () => useCloudSync.getState().signIn(walletClient!, address!))}>
          {address ? 'Sign in to add an email' : 'Connect a wallet first'}
        </Button>
      </div>
    );
  }

  const hasEmail = !!status.email;
  const pending = hasEmail && !status.verified;
  const waitSeconds = status.resendAt ? Math.max(0, Math.ceil((status.resendAt - now) / 1000)) : 0;

  const toggles = (
    <ul className="space-y-1">
      {TOGGLES.map((t) => (
        <li key={t.key}>
          <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4 py-1.5 md:min-h-0">
            <span><span className="block text-sm">{t.label}</span><span className="block text-xs text-text-dim">{t.desc}</span></span>
            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-white" checked={prefs[t.key]} disabled={busy != null}
              onChange={(e) => {
                const next = { ...prefs, [t.key]: e.target.checked };
                setPrefs(next);
                if (status.verified) void run('prefs', () => emailApi.updatePrefs({ [t.key]: e.target.checked }));
              }} />
          </label>
        </li>
      ))}
    </ul>
  );

  if (!hasEmail || editing) {
    return (
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run('subscribe', async () => { await emailApi.subscribe(email, prefs); setEditing(false); setEmail(''); }, 'Check your inbox for a confirmation link.'); }}>
        <p className="text-xs leading-relaxed text-text-muted">We send a confirmation link first. Nothing else is sent until you confirm the address.</p>
        <Input label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        {toggles}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" loading={busy === 'subscribe'}><Mail aria-hidden="true" size={14} />Send confirmation link</Button>
          {editing && <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm">
          {status.verified ? <CheckCircle2 aria-hidden="true" size={15} className="text-green" /> : <Mail aria-hidden="true" size={15} className="text-amber-300" />}
          <span className="font-data">{status.email}</span>
          <span className={status.verified ? 'text-xs text-green' : 'text-xs text-amber-300'}>{status.verified ? 'Confirmed' : 'Waiting for confirmation'}</span>
        </p>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Change</Button>
          <Button size="sm" variant="ghost" loading={busy === 'remove'} onClick={() => void run('remove', () => emailApi.remove(), 'Email removed.')}>Remove</Button>
        </div>
      </div>
      {pending && (
        <p className="text-xs text-text-muted">
          We sent a link to {status.email}. It works for 24 hours. Check spam if you don&apos;t see it.{' '}
          {waitSeconds > 0 ? <span className="text-text-dim">Resend in {waitSeconds}s</span> : <button type="button" className="underline underline-offset-2 hover:text-white" onClick={() => setEditing(true)}>Send a new link</button>}
        </p>
      )}
      {status.verified && toggles}
    </div>
  );
}
