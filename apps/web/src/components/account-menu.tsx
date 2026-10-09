'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  ArrowDownToLine, Check, ChevronDown, Copy, ExternalLink, History, Keyboard, LogOut, PieChart, Settings, User, Wallet,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { useRewardsStore } from '@/lib/rewards-client';
import { TIER_COLORS, TierBadge, fmtPts } from '@/components/rewards/rewards-sections';

const usd = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signedUsd = (n: number) => `${n >= 0 ? '+' : '−'}${usd(Math.abs(n))}`;

/** Deterministic two-tone avatar from the wallet address — recognisable without an image upload. */
export function AddressAvatar({ address, size = 28 }: { address?: string | null; size?: number }) {
  const hex = (address ?? '0x0').replace(/^0x/, '').padEnd(12, '0');
  const h1 = parseInt(hex.slice(0, 6), 16) % 360;
  const h2 = (h1 + 40 + (parseInt(hex.slice(6, 12), 16) % 140)) % 360;
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full ring-1 ring-white/15"
      style={{ width: size, height: size, background: `conic-gradient(from 210deg, hsl(${h1} 85% 60%), hsl(${h2} 80% 45%), hsl(${h1} 85% 60%))` }}
    />
  );
}

function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(address);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch { /* clipboard blocked */ }
      }}
      aria-label={copied ? 'Address copied' : 'Copy wallet address'}
      className="flex h-6 w-6 items-center justify-center rounded-md text-text-dim hover:text-white hover:bg-white/[0.06] focus-ring"
    >
      {copied ? <Check aria-hidden="true" size={12} className="text-green" /> : <Copy aria-hidden="true" size={12} />}
    </button>
  );
}

function useAccountSummary() {
  const user = useStore((s) => s.user);
  const wallet = useStore((s) => s.wallet);
  const positions = useStore((s) => s.positions);
  const address = user?.walletAddress ?? null;
  const upnl = positions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
  return { user, wallet, positions, address, upnl };
}

/** Rewards strip for the account panel; only when this wallet is the rewards account. */
function RewardsStrip({ address, onNavigate }: { address: string | null; onNavigate?: () => void }) {
  const profile = useRewardsStore((s) => (s.status === 'joined' ? s.profile : null));
  if (!profile || !address || profile.address !== address.toLowerCase()) return null;
  const color = TIER_COLORS[profile.tier.tier];
  return (
    <Link href="/rewards" onClick={onNavigate}
      className="block mx-2 mb-1 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 hover:bg-white/[0.05] focus-ring">
      <span className="flex items-center justify-between gap-2">
        <TierBadge tier={profile.tier.tier} label={profile.tier.label} size="sm" />
        <span className="text-xs tabular-nums"><span className="text-white font-medium">{fmtPts(profile.lifetimePoints)}</span> <span className="text-text-dim">pts</span></span>
      </span>
      <span className="mt-2 block h-1 rounded-full bg-white/[0.08] overflow-hidden">
        <span className="block h-full rounded-full" style={{ width: `${Math.round(profile.tier.progress * 100)}%`, background: color }} />
      </span>
      <span className="mt-1 block text-micro text-text-dim">
        {profile.tier.next ? `${fmtPts(profile.tier.pointsToNext)} pts to ${profile.tier.next.label}` : 'Top tier reached'}
        {profile.streak.current > 0 && ` · ${profile.streak.current}d streak`}
      </span>
    </Link>
  );
}

const LINKS = [
  { href: '/portfolio', label: 'Portfolio', icon: PieChart },
  { href: '/wallet', label: 'Deposit & withdraw', icon: Wallet },
  { href: '/history', label: 'History', icon: History },
  { href: '/profile', label: 'Profile', icon: User },
  { href: '/settings', label: 'Settings', icon: Settings },
];

/** Shared body for the desktop dropdown and the mobile sheet. */
export function AccountPanel({ onNavigate, onLogout, compact = false }: {
  onNavigate?: () => void;
  onLogout: () => void;
  compact?: boolean;
}) {
  const { user, wallet, positions, address, upnl } = useAccountSummary();
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);
  return (
    <div>
      <div className="flex items-center gap-3 px-3 pt-3 pb-2.5">
        <AddressAvatar address={address} size={34} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium truncate">{user?.displayName ?? 'Trader'}</p>
          {address && (
            <p className="flex items-center gap-0.5 text-xs text-text-dim font-mono">
              {address.slice(0, 6)}…{address.slice(-4)}
              <CopyAddress address={address} />
              <a href={`https://polygonscan.com/address/${address}`} target="_blank" rel="noopener noreferrer"
                aria-label="View address on Polygonscan (opens in a new tab)"
                className="flex h-6 w-6 items-center justify-center rounded-md hover:text-white hover:bg-white/[0.06] focus-ring">
                <ExternalLink aria-hidden="true" size={12} />
              </a>
            </p>
          )}
        </div>
      </div>

      {wallet && (
        <dl className="mx-2 mb-2 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.06] text-center">
          {[
            { k: 'Available', v: usd(wallet.availableBalance) },
            { k: 'Margin used', v: usd(wallet.marginUsed) },
            { k: 'Unrealized', v: positions.length ? signedUsd(upnl) : '—', tone: positions.length ? (upnl >= 0 ? 'text-green' : 'text-red') : '' },
          ].map(({ k, v, tone }) => (
            <div key={k} className="bg-[#0b0b0b] px-2 py-2">
              <dt className="text-micro text-text-dim">{k}</dt>
              <dd className={clsx('font-data text-label tabular-nums mt-0.5 truncate', tone || 'text-white')}>{v}</dd>
            </div>
          ))}
        </dl>
      )}

      <RewardsStrip address={address} onNavigate={onNavigate} />

      <div className={clsx('py-1 border-t border-white/[0.06]', compact && 'grid grid-cols-2')}>
        {LINKS.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} onClick={onNavigate}
            className="flex items-center gap-2.5 px-3 py-2 text-sm text-text-muted hover:text-white hover:bg-white/[0.04] focus-ring">
            <Icon aria-hidden="true" size={14} />{label}
          </Link>
        ))}
        {!compact && (
          <button type="button" onClick={() => { onNavigate?.(); setShortcutsOpen(true); }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-text-muted hover:text-white hover:bg-white/[0.04] focus-ring">
            <Keyboard aria-hidden="true" size={14} />Keyboard shortcuts
            <kbd className="ml-auto rounded-md bg-white/[0.06] px-1.5 py-0.5 text-micro text-text-dim">?</kbd>
          </button>
        )}
      </div>
      <div className="border-t border-white/[0.06] py-1">
        <button type="button" onClick={onLogout}
          className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-red hover:bg-red/[0.06] focus-ring">
          <LogOut aria-hidden="true" size={14} />Disconnect
        </button>
      </div>
    </div>
  );
}

/** Desktop trigger: avatar + available balance (+ uPnL), opening the account panel. */
export function AccountMenu({ onLogout, showPnl }: { onLogout: () => void; showPnl: boolean }) {
  const { wallet, positions, address, upnl } = useAccountSummary();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="account-panel"
        aria-label="Account"
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          'flex items-center gap-2 h-9 pl-1 pr-2 rounded-full border transition-colors focus-ring',
          open ? 'border-white/[0.16] bg-white/[0.06]' : 'border-white/[0.08] hover:bg-white/[0.05] hover:border-white/[0.14]',
        )}
      >
        <AddressAvatar address={address} />
        {wallet && (
          <span className="hidden xl:flex flex-col items-start leading-none text-left">
            <span className="text-nano uppercase tracking-wider text-text-dim">pUSD available</span>
            <span className="font-data text-label tabular-nums text-white mt-0.5">{usd(wallet.availableBalance)}</span>
          </span>
        )}
        {wallet && showPnl && positions.length > 0 && (
          <span className={clsx('hidden 2xl:inline font-data text-label tabular-nums border-l border-white/[0.08] pl-2', upnl >= 0 ? 'text-green' : 'text-red')}>
            {signedUsd(upnl)}
          </span>
        )}
        <ChevronDown aria-hidden="true" size={14} className={clsx('text-text-muted transition-transform', open && 'rotate-180')} />
      </button>
      <div id="account-panel" hidden={!open}
        className="absolute right-0 top-[calc(100%+8px)] w-[19rem] floating-nav-dropdown animate-fade-in z-50 overflow-hidden">
        {open && <AccountPanel onNavigate={() => setOpen(false)} onLogout={() => { setOpen(false); onLogout(); }} />}
      </div>
    </div>
  );
}

export function DepositButton({ className }: { className?: string }) {
  return (
    <Link href="/wallet"
      className={clsx(
        'group inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-brand text-black text-sm font-semibold shadow-[0_0_20px_rgba(201,255,51,0.2)] hover:shadow-[0_0_28px_rgba(201,255,51,0.35)] active:scale-[0.98] transition-all focus-ring',
        className,
      )}>
      <ArrowDownToLine aria-hidden="true" size={15} className="transition-transform group-hover:translate-y-0.5" />
      Deposit
    </Link>
  );
}
