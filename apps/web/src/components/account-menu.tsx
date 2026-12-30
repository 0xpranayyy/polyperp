'use client';

import { FundingNavItem } from './funding/terminal-funding';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import {
  ArrowDownToLine, Bot, Check, ChevronDown, Copy, ExternalLink, History, Keyboard, LogOut, PieChart, Settings, User, Wallet, Wifi,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { useRewardsStore } from '@/lib/rewards-client';
import { TIER_COLORS, TierBadge, fmtPts } from '@/components/rewards/rewards-sections';
import { usePolymarketProfileImage } from '@/lib/use-polymarket-profile-image';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { WalletConnectButton } from '@/components/wallet-connect-button';

const usd = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signedUsd = (n: number) => `${n >= 0 ? '+' : '−'}${usd(Math.abs(n))}`;

/** Deterministic two-tone avatar from the wallet address — recognisable without an image upload. */
export function AddressAvatar({ address, size = 28 }: { address?: string | null; size?: number }) {
  const profileImage = usePolymarketProfileImage(address);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const hex = (address ?? '0x0').replace(/^0x/, '').padEnd(12, '0');
  const h1 = parseInt(hex.slice(0, 6), 16) % 360;
  const h2 = (h1 + 40 + (parseInt(hex.slice(6, 12), 16) % 140)) % 360;
  return (
    <span
      aria-hidden="true"
      className="relative inline-block shrink-0 overflow-hidden rounded-full ring-1 ring-white/15"
      style={{ width: size, height: size, background: `conic-gradient(from 210deg, hsl(${h1} 85% 60%), hsl(${h2} 80% 45%), hsl(${h1} 85% 60%))` }}
    >
      {profileImage && failedImage !== profileImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={profileImage}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full rounded-full object-cover"
          onError={() => setFailedImage(profileImage)}
        />
      )}
    </span>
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
      className="flex h-8 w-8 items-center justify-center rounded-lg text-text-dim transition-colors hover:text-white hover:bg-white/[0.06] focus-ring"
    >
      {copied ? <Check aria-hidden="true" size={12} className="text-green" /> : <Copy aria-hidden="true" size={12} />}
    </button>
  );
}

function useAccountSummary() {
  const user = useStore((s) => s.user);
  const wallet = useStore((s) => s.wallet);
  const positions = useStore((s) => s.positions);
  const { address: connectedAddress } = usePolymarketWalletClient();
  const address = user?.walletAddress ?? connectedAddress ?? null;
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
  { group: 'Trading', href: '/portfolio', label: 'Portfolio', icon: PieChart },
  { group: 'Trading', href: '/wallet', label: 'Deposit & withdraw', icon: Wallet },
  { group: 'Trading', href: '/history', label: 'History', icon: History },
  { group: 'Account', href: '/profile', label: 'Profile', icon: User },
  { group: 'Account', href: '/agent', label: 'Connect an agent', icon: Bot },
  { group: 'Account', href: '/settings', label: 'Settings', icon: Settings },
];

/** Shared body for the desktop dropdown and the mobile sheet. */
export function AccountPanel({ onNavigate, onLogout, onDisconnect, onSwitchWallet, compact = false }: {
  onNavigate?: () => void;
  onLogout: () => void;
  onDisconnect: () => void;
  onSwitchWallet: () => void;
  compact?: boolean;
}) {
  const { user, wallet, positions, address, upnl } = useAccountSummary();
  const { authenticated, walletFailed, retryWallet } = usePolymarketWalletClient();
  const pathname = usePathname();
  const token = useStore((s) => s.token);
  const walletSetupDismissedFor = useStore((s) => s.walletSetupDismissedFor);
  const setWalletSetupDismissedFor = useStore((s) => s.setWalletSetupDismissedFor);
  const setWalletSetupRequired = useStore((s) => s.setWalletSetupRequired);
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);
  return (
    <div>
      <div className="flex items-center gap-3 px-4 pb-3 pt-4">
        <Link href="/profile" onClick={onNavigate} aria-label="Open profile" className="shrink-0 rounded-full focus-ring">
          <AddressAvatar address={address} size={32} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link href="/profile" onClick={onNavigate} className="block truncate rounded-sm text-sm font-medium hover:text-white focus-ring">
            {user?.displayName ?? 'Trader'}
          </Link>
          {address && <div className="mt-0.5 flex items-center gap-1 font-mono text-xs text-text-dim">
            <span>{address.slice(0, 6)}…{address.slice(-4)}</span>
            <CopyAddress address={address} />
            <a href={`https://polygonscan.com/address/${address}`} target="_blank" rel="noopener noreferrer"
              aria-label="View address on Polygonscan (opens in a new tab)"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-text-dim transition-colors hover:bg-white/[0.06] hover:text-white focus-ring">
              <ExternalLink aria-hidden="true" size={12} />
            </a>
          </div>}
        </div>
        {authenticated && <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-green/20 bg-green/[0.06] px-2 py-1 text-[10px] font-medium text-green">
          <span className="h-1.5 w-1.5 rounded-full bg-green" />Connected
        </span>}
      </div>

      {!token && authenticated && (
        <div className="mx-3 mb-3 flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-2">
          <Wifi aria-hidden="true" size={14} className={walletFailed ? 'shrink-0 text-amber-400' : 'shrink-0 text-green'} />
          <p className="min-w-0 flex-1 text-xs leading-5 text-text-muted">
            {walletFailed ? 'Wallet setup needs attention.' : 'Wallet connected. Trading approval is separate.'}
          </p>
          {walletFailed && <button type="button" onClick={() => { retryWallet(); onNavigate?.(); }} className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-white transition-colors hover:bg-white/[0.08] focus-ring">Retry</button>}
          {walletSetupDismissedFor === address?.toLowerCase() && (
            <button type="button" onClick={() => { setWalletSetupDismissedFor(null); setWalletSetupRequired(true); onNavigate?.(); }} className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-white transition-colors hover:bg-white/[0.08] focus-ring">
              Continue setup
            </button>
          )}
        </div>
      )}

      {wallet && (
        <dl className="mx-3 mb-3 grid grid-cols-3 gap-1.5 text-center">
          {[
            { k: 'Available', v: usd(wallet.availableBalance) },
            { k: 'Margin used', v: usd(wallet.marginUsed) },
            { k: 'Unrealized', v: positions.length ? signedUsd(upnl) : '—', tone: positions.length ? (upnl >= 0 ? 'text-green' : 'text-red') : '' },
          ].map(({ k, v, tone }) => (
            <div key={k} className="min-w-0 rounded-lg border border-white/[0.06] bg-white/[0.025] px-2 py-2.5">
              <dt className="truncate text-[10px] uppercase tracking-[0.08em] text-text-dim">{k}</dt>
              <dd className={clsx('mt-1 truncate font-data text-xs font-medium tabular-nums', tone || 'text-white')}>{v}</dd>
            </div>
          ))}
        </dl>
      )}

      <RewardsStrip address={address} onNavigate={onNavigate} />

      {(['Trading', 'Account'] as const).map((group) => (
        <section key={group} className="border-t border-white/[0.07] px-2 py-2">
          <h2 className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-dim">{group}</h2>
          <div className={clsx(compact && 'grid grid-cols-2')}>
            {LINKS.filter(({ href, group: linkGroup }) => linkGroup === group && (href !== '/profile' || !!address)).map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return <FundingNavItem key={href} href={href} onClick={onNavigate} aria-current={active ? 'page' : undefined}
                className={clsx('mx-1 flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-ring', active ? 'bg-white/[0.07] text-white' : 'text-text-muted hover:bg-white/[0.05] hover:text-white')}>
                <Icon aria-hidden="true" size={15} className={active ? 'text-brand' : 'text-text-dim'} />{label}
              </FundingNavItem>;
            })}
            {group === 'Account' && !compact && (
              <button type="button" onClick={() => { onNavigate?.(); setShortcutsOpen(true); }}
                className="mx-1 flex min-h-10 w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg px-3 text-sm font-medium text-text-muted transition-colors hover:bg-white/[0.05] hover:text-white focus-ring">
                <Keyboard aria-hidden="true" size={14} className="text-text-dim" />Keyboard shortcuts
                <kbd className="ml-auto rounded-md border border-white/[0.07] bg-white/[0.04] px-1.5 py-0.5 text-micro text-text-dim">?</kbd>
              </button>
            )}
          </div>
        </section>
      ))}
      <div className={clsx('border-t border-white/[0.07] px-2 py-2', compact && 'grid grid-cols-2')}>
        {authenticated || token ? <>
          <button type="button" onClick={() => { onNavigate?.(); onSwitchWallet(); }}
            className="mx-1 flex min-h-10 w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg px-3 text-sm font-medium text-text-muted transition-colors hover:bg-white/[0.05] hover:text-white focus-ring">
            <User aria-hidden="true" size={14} className="text-text-dim" />Switch wallet
          </button>
          <button type="button" onClick={() => { onNavigate?.(); onLogout(); }}
            className="mx-1 flex min-h-10 w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg px-3 text-sm font-medium text-text-muted transition-colors hover:bg-white/[0.05] hover:text-white focus-ring">
            <LogOut aria-hidden="true" size={14} className="text-text-dim" />Log out of PerpsX
          </button>
          <button type="button" onClick={() => { onNavigate?.(); onDisconnect(); }}
            className="mx-1 flex min-h-10 w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg px-3 text-sm font-medium text-red transition-colors hover:bg-red/[0.06] focus-ring">
            <LogOut aria-hidden="true" size={14} />Disconnect wallet
          </button>
          {!compact && <p className="px-3 pt-1 text-[10px] leading-relaxed text-text-dim">Logging out keeps your Polymarket trading approval. Revoke it in Settings → Privacy.</p>}
        </> : <div className={clsx('px-2 py-2', compact && 'col-span-2')}><WalletConnectButton className="w-full justify-center" /></div>}
      </div>
    </div>
  );
}

/** Profile identity links directly to Profile; the chevron independently opens the account panel. */
export function AccountMenu({ onLogout, onDisconnect, onSwitchWallet, showPnl }: { onLogout: () => void; onDisconnect: () => void; onSwitchWallet: () => void; showPnl: boolean }) {
  const { wallet, positions, address, upnl } = useAccountSummary();
  const { authenticated } = usePolymarketWalletClient();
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
      <div className={clsx(
        'flex h-11 items-center rounded-full border transition-colors sm:h-9',
        open ? 'border-white/[0.16] bg-white/[0.06]' : 'border-white/[0.08] hover:bg-white/[0.05] hover:border-white/[0.14]',
      )}>
        <Link href={address ? '/profile' : '/settings'} aria-label={address ? 'Go to Profile' : 'Account and recovery'} className="flex h-full min-w-0 items-center gap-2 rounded-l-full py-1 pl-1 pr-2 focus-ring">
          {address ? <AddressAvatar address={address} /> : <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-text-muted"><User aria-hidden="true" size={15} /></span>}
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
        </Link>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="account-panel"
          aria-label={open ? 'Close account and recovery menu' : authenticated ? 'Open account and recovery menu' : 'Open account menu'}
          onClick={() => setOpen((o) => !o)}
          className="flex h-full min-h-11 w-11 shrink-0 items-center justify-center rounded-r-full text-text-muted hover:text-white focus-ring sm:min-h-9 sm:w-9"
        >
          <ChevronDown aria-hidden="true" size={14} className={clsx('transition-transform', open && 'rotate-180')} />
        </button>
      </div>
      <div id="account-panel" hidden={!open}
        className="absolute right-0 top-[calc(100%+8px)] max-h-[min(42rem,calc(100dvh-6rem))] w-[min(22rem,calc(100vw-1.5rem))] floating-nav-dropdown animate-fade-in z-50 overflow-x-hidden overflow-y-auto overscroll-contain">
        {open && <AccountPanel onNavigate={() => setOpen(false)} onLogout={onLogout} onDisconnect={onDisconnect} onSwitchWallet={onSwitchWallet} />}
      </div>
    </div>
  );
}

export function DepositButton({ className, onClick }: { className?: string; onClick?: () => void }) {
  return (
    <FundingNavItem deposit href="/wallet" onClick={onClick}
      className={clsx(
        'group inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-brand text-black text-sm font-semibold active:scale-[0.98] transition-all focus-ring',
        className,
      )}>
      <ArrowDownToLine aria-hidden="true" size={15} className="transition-transform group-hover:translate-y-0.5" />
      Deposit
    </FundingNavItem>
  );
}
