'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import {
  Activity, Check, ChevronRight, Copy, ExternalLink, History, KeyRound, Layers, PieChart, Receipt, Settings, User, Wallet,
} from 'lucide-react';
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
import { Button, Card, Input, PageHeader, Skeleton, Spinner, Stat } from '@/components/ui';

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
          pushToast('Could not copy. Select the address manually.', 'error');
        }
      }}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[calc(var(--radius-control)-4px)] text-text-muted transition-colors hover:bg-white/[0.06] hover:text-white focus-ring"
    >
      {copied ? <Check aria-hidden="true" size={14} className="text-green" /> : <Copy aria-hidden="true" size={14} />}
    </button>
  );
}

export default function ProfilePage() {
  // Selectors, not the whole store: the store changes on every price tick.
  const token = useStore((s) => s.token);
  const user = useStore((s) => s.user);
  const refreshUser = useStore((s) => s.refreshUser);
  const rewards = useRewardsStore((s) => (s.status === 'joined' ? s.profile : null));
  const [stats, setStats] = useState<Awaited<ReturnType<typeof api.getPortfolioStats>> | null>(null);
  const [statsState, setStatsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [displayName, setDisplayName] = useState('');
  const [saving, setSaving] = useState(false);
  const [tradingAccount, setTradingAccount] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    setStatsState('loading');
    api.getPortfolioStats(token)
      .then((s) => { setStats(s); setStatsState('ready'); })
      .catch(() => setStatsState('error'));
  }, [token]);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setTradingAccount(loadResolvedAccount(user.walletAddress));
  }, [user]);

  if (!token) {
    return (
      <div className="max-w-[880px] mx-auto px-4 py-8">
        <ConnectPrompt />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-[880px] mx-auto px-4 py-16 flex justify-center">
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
    { label: 'Signer wallet', value: user.walletAddress, hint: 'The wallet you connected. It signs your trading session.', icon: Wallet },
    ...(tradingAccount && tradingAccount.toLowerCase() !== user.walletAddress.toLowerCase()
      ? [{ label: 'Polymarket account', value: tradingAccount, hint: 'Where your collateral and positions live. Orders trade as this account.', icon: User }]
      : []),
    ...(user.proxyWalletAddress && user.proxyWalletAddress.toLowerCase() !== user.walletAddress.toLowerCase()
      ? [{ label: 'Session key', value: user.proxyWalletAddress, hint: 'Delegated key for this trading session. It expires and can be revoked.', icon: KeyRound }]
      : []),
  ];

  return (
    <div className="max-w-[880px] mx-auto px-4 py-8 pb-24 md:pb-8 animate-fade-in">
      <PageHeader
        eyebrow="Account"
        title="Profile"
        actions={<Button asChild variant="ghost" size="sm"><Link href="/settings"><Settings aria-hidden="true" size={14} />Settings</Link></Button>}
      />

      {/* Identity */}
      <Card className="relative mb-4 overflow-hidden !p-0">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-brand/[0.08] to-transparent" />
        <div className="relative flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-7">
          <div className="relative shrink-0">
            <span aria-hidden className="absolute inset-0 rounded-full bg-brand/20 blur-xl" />
            <span className="relative block rounded-full p-1 ring-1 ring-white/10">
              <AddressAvatar address={user.walletAddress} size={72} />
            </span>
          </div>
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
              <p className="mt-1 text-xs text-text-dim">Trading as Polymarket account <span className="font-mono text-text-muted">{short(tradingAccount)}</span></p>
            )}
          </div>
        </div>
      </Card>

      {/* Account snapshot */}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'Account value', value: stats ? usd(stats.balance) : null, icon: Wallet },
          { label: 'Unrealized PnL', value: stats ? (stats.openPositions ? signedUsd(stats.unrealizedPnl) : '—') : null, icon: Activity,
            positive: stats && stats.openPositions ? stats.unrealizedPnl >= 0 : undefined },
          { label: 'Fills', value: stats ? stats.totalTrades.toLocaleString() : null, icon: Receipt },
          { label: 'Open positions', value: stats ? String(stats.openPositions) : null, icon: Layers },
        ].map(({ label, value, icon: Icon, positive }) => (
          <Card key={label} className="relative">
            <Icon aria-hidden="true" size={15} className="absolute right-4 top-4 text-text-ghost" />
            {statsState === 'loading'
              ? <><Skeleton className="h-3 w-20" /><Skeleton className="mt-2.5 h-6 w-24" /></>
              : <Stat label={label} value={statsState === 'error' ? '—' : (value ?? '—')} positive={positive ?? undefined} />}
          </Card>
        ))}
      </div>
      {statsState === 'error' && <p className="-mt-2 mb-4 text-xs text-text-dim">Account stats are unavailable right now.</p>}

      {rewardsMine && (
        <Link href="/rewards" className="surface-card surface-card--interactive mb-4 flex items-center gap-4 rounded-[var(--radius-panel)] border border-border p-4 focus-ring">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-black/30" style={{ color: TIER_COLORS[rewardsMine.tier.tier] }}>
            <PieChart aria-hidden="true" size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{fmtPts(rewardsMine.lifetimePoints)} points · {rewardsMine.tier.label}</p>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.08]">
              <div className="h-full rounded-full" style={{ width: `${Math.round(rewardsMine.tier.progress * 100)}%`, background: TIER_COLORS[rewardsMine.tier.tier] }} />
            </div>
            <p className="mt-1 text-micro text-text-dim">
              {rewardsMine.tier.next ? `${fmtPts(rewardsMine.tier.pointsToNext)} pts to ${rewardsMine.tier.next.label}` : 'Top tier reached'}
            </p>
          </div>
          <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-text-dim" />
        </Link>
      )}

      <div className="grid gap-4 md:grid-cols-[1fr_1.2fr]">
        {/* Display name */}
        <Card className="!p-5">
          <h3 className="text-sm font-semibold">Display name</h3>
          <p className="mt-1 mb-4 text-xs text-text-dim">Shown in the app on this device only. It is not public and not sent to Polymarket.</p>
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
          <h3 className="px-5 pt-5 pb-1 text-sm font-semibold">Addresses</h3>
          <ul className="divide-y divide-border">
            {addresses.map(({ label, value, hint, icon: Icon }) => (
              <li key={label} className="flex items-start gap-3 px-5 py-3.5">
                <Icon aria-hidden="true" size={15} className="mt-0.5 shrink-0 text-text-dim" />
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
      <nav aria-label="Account pages" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { href: '/portfolio', label: 'Portfolio', icon: PieChart },
          { href: '/wallet', label: 'Wallet', icon: Wallet },
          { href: '/history', label: 'History', icon: History },
          { href: '/settings', label: 'Settings', icon: Settings },
        ].map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href}
            className={clsx('surface-card surface-card--interactive group flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-border px-4 py-3 text-sm focus-ring')}>
            <span className="flex items-center gap-2.5"><Icon aria-hidden="true" size={15} className="text-text-dim group-hover:text-brand transition-colors" />{label}</span>
            <ChevronRight aria-hidden="true" size={14} className="text-text-dim transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </nav>
    </div>
  );
}
