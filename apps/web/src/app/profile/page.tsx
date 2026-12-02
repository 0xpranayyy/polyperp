'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronRight, Copy, ExternalLink, Settings, Share2 } from 'lucide-react';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { getAccountRole } from '@/lib/accounts';
import { loadResolvedAccount } from '@/lib/polymarket/credentials';
import { signedUsd, usd } from '@/lib/format-account';
import { pushToast } from '@/lib/toast-store';
import { useRewardsStore } from '@/lib/rewards-client';
import { ConnectPrompt } from '@/components/connect-prompt';
import { AddressAvatar } from '@/components/account-menu';
import { TierBadge, TIER_COLORS, fmtPts } from '@/components/rewards/rewards-sections';
import { Button, Card, Input, PageHeader, SectionHeading, Skeleton, Spinner, Stat } from '@/components/ui';

const NAME_MAX = 32;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          pushToast(`Could not copy ${label}. Select it manually.`, 'error');
        }
      }}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[calc(var(--radius-control)-4px)] text-text-muted transition-colors hover:bg-white/[0.06] hover:text-white focus-ring"
    >
      {copied ? <Check aria-hidden="true" size={14} className="text-green" /> : <Copy aria-hidden="true" size={14} />}
    </button>
  );
}

function ShareInviteButton({ value, label }: { value: string; label: string }) {
  const [shared, setShared] = useState(false);
  const [error, setError] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        setError(false);
        try {
          if (typeof navigator.share === 'function') {
            await navigator.share({ title: 'PerpsX invite', text: 'Use this single-use link to request PerpsX access.', url: value });
          } else {
            await navigator.clipboard.writeText(value);
            pushToast(`${label} link copied`, 'success');
          }
          setShared(true);
          window.setTimeout(() => setShared(false), 1800);
        } catch (reason) {
          if (reason instanceof DOMException && reason.name === 'AbortError') return;
          setError(true);
          pushToast('Could not share this invite. Use Copy link instead.', 'error');
        }
      }}
      aria-label={error ? `Could not share ${label}` : shared ? `${label} shared` : `Share ${label}`}
      title={error ? 'Share failed' : shared ? 'Shared' : 'Share invite'}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[calc(var(--radius-control)-4px)] text-text-muted transition-colors hover:bg-white/[0.06] hover:text-white focus-ring"
    >
      {shared ? <Check aria-hidden="true" size={14} className="text-green" /> : <Share2 aria-hidden="true" size={14} className={error ? 'text-red' : undefined} />}
    </button>
  );
}

export default function ProfilePage() {
  // Selectors, not the whole store: the store changes on every price tick.
  const token = useStore((s) => s.token);
  const user = useStore((s) => s.user);
  const refreshUser = useStore((s) => s.refreshUser);
  const rewards = useRewardsStore((s) => (s.status === 'joined' ? s.profile : null));
  const refreshRewards = useRewardsStore((s) => s.refresh);
  const [stats, setStats] = useState<Awaited<ReturnType<typeof api.getPortfolioStats>> | null>(null);
  const [statsState, setStatsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [displayName, setDisplayName] = useState('');
  const [saving, setSaving] = useState(false);
  const [tradingAccount, setTradingAccount] = useState<string | null>(null);
  const [betaReferral, setBetaReferral] = useState<{ allowance: number; used: number; remaining: number; codes: { id: number; status: string; code: string | null; expiresAt: string | null }[]; code?: string | null } | null>(null);
  const [betaInviteState, setBetaInviteState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [betaMode, setBetaMode] = useState<'INVITE_ONLY' | 'PUBLIC' | 'UNKNOWN'>('UNKNOWN');

  const loadBetaInvites = useCallback(async (signal?: AbortSignal) => {
    setBetaInviteState('loading');
    try {
      let response: Response | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        response = await fetch('/api/beta/me', { credentials: 'same-origin', cache: 'no-store', signal });
        if (response.status !== 401 || attempt === 2) break;
        await new Promise((resolve) => window.setTimeout(resolve, 350));
      }
      if (!response?.ok) throw new Error('beta_profile_unavailable');
      const data = await response.json();
      if (!data?.authenticated || !data?.referral) throw new Error('beta_profile_unavailable');
      setBetaMode(data.mode === 'PUBLIC' ? 'PUBLIC' : 'INVITE_ONLY');
      setBetaReferral(data.referral);
      setBetaInviteState('ready');
    } catch {
      if (signal?.aborted) return;
      setBetaInviteState('error');
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    setStatsState('loading');
    api.getPortfolioStats(token)
      .then((s) => { setStats(s); setStatsState('ready'); })
      .catch(() => setStatsState('error'));
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void loadBetaInvites(controller.signal);
    return () => controller.abort();
  }, [token, loadBetaInvites]);

  useEffect(() => {
    if (token) void refreshRewards({ force: true });
  }, [token, refreshRewards]);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setTradingAccount(loadResolvedAccount(user.walletAddress));
  }, [user]);

  if (!token) {
    return (
      <div className="mx-auto max-w-[1040px] px-4 py-8 sm:px-6">
        <ConnectPrompt />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto flex max-w-[1040px] justify-center px-4 py-20 sm:px-6">
        <Spinner size="lg" />
      </div>
    );
  }

  const trimmed = displayName.trim();
  const dirty = trimmed !== user.displayName && trimmed.length > 0;
  const role = getAccountRole(user.walletAddress);
  const rewardsMine = rewards && rewards.address === user.walletAddress.toLowerCase() ? rewards : null;

  const save = async () => {
    if (!token || !dirty) return;
    setSaving(true);
    try {
      await api.updateProfile(token, { displayName: trimmed });
      await refreshUser();
      pushToast('Display name saved on this device', 'success');
    } catch {
      pushToast('Could not save your display name', 'error');
    } finally {
      setSaving(false);
    }
  };

  const addresses = [
    { label: 'Signer wallet', value: user.walletAddress, hint: 'The wallet you connected. It signs your trading session.' },
    ...(tradingAccount && tradingAccount.toLowerCase() !== user.walletAddress.toLowerCase()
      ? [{ label: 'Polymarket account', value: tradingAccount, hint: 'Where your collateral and positions live. Orders trade as this account.' }]
      : []),
    ...(user.proxyWalletAddress && user.proxyWalletAddress.toLowerCase() !== user.walletAddress.toLowerCase()
      ? [{ label: 'Session key', value: user.proxyWalletAddress, hint: 'Delegated key for this trading session. It expires and can be revoked.' }]
      : []),
  ];

  return (
    <div className="mx-auto max-w-[1040px] px-4 pb-8 pt-6 sm:px-6 sm:pt-9 animate-fade-in">
      <PageHeader
        title="Profile"
        description="Your PerpsX identity and trading account at a glance."
        actions={<Button asChild variant="ghost" size="sm"><Link href="/settings"><Settings aria-hidden="true" size={14} />Settings</Link></Button>}
      />

      {/* Identity */}
      <Card padding={false} className="mb-5 overflow-hidden">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6">
          <span className="block shrink-0 rounded-full ring-1 ring-white/10 ring-offset-4 ring-offset-surface">
            <AddressAvatar address={user.walletAddress} size={64} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-2xl font-semibold tracking-tight">{user.displayName}</h2>
              <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-micro font-medium capitalize text-text-muted">{role}</span>
              {rewardsMine && <TierBadge tier={rewardsMine.tier.tier} label={rewardsMine.tier.label} size="sm" />}
            </div>
            <div className="mt-1.5 flex items-center gap-1 font-mono text-sm text-text-muted">
              {short(user.walletAddress)}
              <CopyButton value={user.walletAddress} label="wallet address" />
              <a href={`https://polygonscan.com/address/${user.walletAddress}`} target="_blank" rel="noopener noreferrer"
                aria-label="View wallet on Polygonscan (opens in a new tab)"
                className="flex h-8 w-8 items-center justify-center rounded-[calc(var(--radius-control)-4px)] hover:bg-white/[0.06] hover:text-white focus-ring">
                <ExternalLink aria-hidden="true" size={14} />
              </a>
            </div>
            {tradingAccount && tradingAccount.toLowerCase() !== user.walletAddress.toLowerCase() && (
              <p className="mt-1.5 text-xs text-text-dim">Trading account <span className="ml-1 font-mono text-text-muted">{short(tradingAccount)}</span></p>
            )}
          </div>
        </div>
      </Card>

      {/* Account snapshot */}
      <section aria-labelledby="account-overview-heading" className="mb-5">
        <Card padding={false} className="overflow-hidden">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
            <div>
              <h2 id="account-overview-heading" className="text-sm font-semibold">Account overview</h2>
              <p className="mt-0.5 text-xs text-text-dim">Current Polymarket Perps activity</p>
            </div>
            {statsState === 'error' && <span role="status" className="text-xs text-text-dim">Stats unavailable</span>}
          </div>
          <dl className="grid grid-cols-2 divide-x divide-y divide-border lg:grid-cols-4 lg:divide-y-0">
          {[
            { label: 'Account value', value: stats ? usd(stats.balance) : null },
            { label: 'Unrealized PnL', value: stats ? (stats.openPositions ? signedUsd(stats.unrealizedPnl) : '—') : null,
              positive: stats && stats.openPositions ? stats.unrealizedPnl >= 0 : undefined },
            { label: 'Recent fills', value: stats ? (stats.fillsCapped ? `${stats.totalTrades}+` : stats.totalTrades.toLocaleString()) : null },
            { label: 'Open positions', value: stats ? String(stats.openPositions) : null },
          ].map(({ label, value, positive }) => (
            <div key={label} className="min-h-[92px] min-w-0 px-4 py-4 sm:px-5">
              {statsState === 'loading'
                ? <><Skeleton className="h-3 w-24" /><Skeleton className="mt-3 h-6 w-28" /></>
                : <Stat label={label} value={value ?? '—'} positive={positive ?? undefined} />}
            </div>
          ))}
          </dl>
        </Card>
      </section>

      {rewardsMine && (
        <Link href="/rewards" className="surface-card surface-card--interactive mb-5 flex items-center gap-4 rounded-[var(--radius-panel)] border border-border p-5 focus-ring">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-dim">Rewards</p>
            <p className="mt-1 text-base font-semibold tracking-tight">{fmtPts(rewardsMine.lifetimePoints)} points <span className="text-text-muted">· {rewardsMine.tier.label}</span></p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
              <div className="h-full rounded-full" style={{ width: `${Math.round(rewardsMine.tier.progress * 100)}%`, background: TIER_COLORS[rewardsMine.tier.tier] }} />
            </div>
            <p className="mt-1.5 text-xs text-text-dim">
              {rewardsMine.tier.next ? `${fmtPts(rewardsMine.tier.pointsToNext)} pts to ${rewardsMine.tier.next.label}` : 'Top tier reached'}
            </p>
          </div>
          <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-text-dim" />
        </Link>
      )}

      {betaMode !== 'PUBLIC' && <div id="beta-invites" className="scroll-mt-32">
      {betaInviteState === 'loading' && (
        <div role="status"><Card className="mb-4 flex items-center gap-3"><Spinner size="sm" /><span className="text-sm text-text-muted">Loading your invites…</span></Card></div>
      )}
      {betaInviteState === 'error' && (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="text-sm font-semibold">Invites unavailable</h3><p className="mt-1 text-xs text-text-muted">Your invite status could not be loaded. No codes were changed.</p></div>
          <Button variant="secondary" size="sm" onClick={() => void loadBetaInvites()}>Retry</Button>
        </Card>
      )}
      {betaInviteState === 'ready' && betaReferral && betaReferral.allowance > 0 && (
        <Card className="mb-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="text-sm font-semibold">Access invites</h3><p className="mt-1 text-xs text-text-muted">{betaReferral.remaining} of {betaReferral.allowance} invitations remaining. Invites grant app access only; they do not award points or payouts.</p></div>
          </div>
          {(betaReferral.codes ?? []).map((invite, index) => {
            const link = invite.code ? `${window.location.origin}/invite?code=${encodeURIComponent(invite.code)}` : null;
            return <div key={invite.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"><div className="min-w-0"><p className="text-[11px] capitalize text-text-dim">Invite {index + 1} · {invite.status}{invite.expiresAt ? ` · expires ${new Date(invite.expiresAt).toLocaleDateString()}` : ''}</p>{link ? <p className="truncate break-all font-mono text-xs text-text-muted">{link}</p> : <p className="text-xs text-text-muted">This single-use code is {invite.status}.</p>}</div>{link && <div className="flex shrink-0 items-center"><CopyButton value={link} label={`invite ${index + 1}`} /><ShareInviteButton value={link} label={`invite ${index + 1}`} /></div>}</div>;
          })}
        </Card>
      )}
      {betaInviteState === 'ready' && betaReferral && betaReferral.allowance === 0 && (
        <Card className="mb-4"><h3 className="text-sm font-semibold">Access invites</h3><p className="mt-1 text-xs text-text-muted">No invites are currently available for this account.</p></Card>
      )}
      </div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[0.85fr_1.15fr]">
        {/* Display name */}
        <Card className="!p-5 sm:!p-6">
          <SectionHeading title="Display name" description="Personalize how your account appears in PerpsX." />
          <p className="mb-4 text-xs leading-relaxed text-text-dim">This name is stored on this device only. It is not public and is not sent to Polymarket.</p>
          <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <Input
              label="Name"
              value={displayName}
              maxLength={NAME_MAX}
              onChange={(e) => setDisplayName(e.target.value)}
              hint={`${trimmed.length}/${NAME_MAX} characters`}
            />
            <div className="mt-4 flex items-center gap-2">
              <Button type="submit" size="sm" loading={saving} disabled={!dirty || saving}>Save</Button>
              {dirty && !saving && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setDisplayName(user.displayName)}>Cancel</Button>
              )}
            </div>
          </form>
        </Card>

        {/* Addresses */}
        <Card padding={false}>
          <div className="px-5 pt-5 sm:px-6"><SectionHeading title="Wallets and keys" description="See which address signs in and where your Perps account is held." /></div>
          <ul className="divide-y divide-border">
            {addresses.map(({ label, value, hint }) => (
              <li key={label} className="flex items-start gap-3 px-5 py-4 sm:px-6">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-text-muted">{label}</p>
                  <p className="mt-0.5 truncate font-mono text-sm">{value}</p>
                  <p className="mt-0.5 text-micro text-text-dim">{hint}</p>
                </div>
                <CopyButton value={value} label={label.toLowerCase()} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {/* Quick links */}
      <nav aria-label="Account pages" className="mt-7 grid grid-cols-2 gap-3 border-t border-border pt-5 sm:grid-cols-4">
        {[
          { href: '/portfolio', label: 'Portfolio' },
          { href: '/wallet', label: 'Wallet' },
          { href: '/history', label: 'History' },
          { href: '/settings', label: 'Settings' },
        ].map(({ href, label }) => (
          <Link key={href} href={href} className="group flex min-h-12 items-center justify-between gap-2 rounded-[var(--radius-control)] border border-border bg-surface px-3.5 text-sm text-text-muted transition-colors hover:border-border-hover hover:bg-surface-2 hover:text-white focus-ring sm:px-4">
            {label}
            <ChevronRight aria-hidden="true" size={15} className="shrink-0 text-text-dim transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </nav>
    </div>
  );
}
