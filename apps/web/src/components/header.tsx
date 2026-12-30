'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { usePrivy } from '@privy-io/react-auth';
import { LayoutGrid, TrendingUp, Wallet, Settings, User, Command, LogOut, ChevronDown, PieChart, History, Search, Trophy } from 'lucide-react';
import { useStore } from '@/lib/store';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { WalletConnectButton } from './wallet-connect-button';
import { CommandPalette } from './command-palette';
import { SessionIndicator } from './session-indicator';
import { BrandMark } from '@/components/brand/logo';
import { useDisplaySettings } from '@/hooks/use-display-settings';
import { getFeatureFlags } from '@/lib/feature-flags';
import { RewardsChip } from '@/components/rewards/rewards-chip';
import { AddressAvatar } from './account-menu';

const nav = [
  { href: '/markets', label: 'Markets', icon: LayoutGrid },
  { href: DEFAULT_TRADE_HREF, label: 'The Terminal', icon: TrendingUp },
  { href: '/portfolio', label: 'Portfolio', icon: PieChart },
  { href: '/history', label: 'History', icon: History },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
  ...(getFeatureFlags().rewards ? [{ href: '/rewards', label: 'Rewards', icon: Trophy }] : []),
];

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { authenticated, logout: privyLogout } = usePrivy();
  const token = useStore((s) => s.token);
  const user = useStore((s) => s.user);
  const wallet = useStore((s) => s.wallet);
  const positions = useStore((s) => s.positions);
  const { showPnlInHeader } = useDisplaySettings();
  const logout = useStore((s) => s.logout);
  const setCommandOpen = useStore((s) => s.setCommandOpen);
  const refreshWallet = useStore((s) => s.refreshWallet);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isAuthPage = pathname.startsWith('/auth') || pathname.startsWith('/onboarding');
  const isAdminPage = pathname === '/admin' || pathname.startsWith('/admin/');

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [setCommandOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [menuOpen]);

  useEffect(() => { if (token) refreshWallet(); }, [token, refreshWallet]);

  if (isAuthPage) return null;

  const unrealizedPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0);

  const handleLogout = () => {
    setMenuOpen(false);
    void (async () => {
      if (authenticated) await privyLogout();
      logout();
      router.push('/');
    })();
  };

  return (
    <>
      <header className="sticky top-[var(--ops-banner-h,0px)] z-40 border-b border-border bg-bg/95 backdrop-blur-xl">
        <div className="mx-auto flex h-[52px] w-full max-w-[1840px] items-center justify-between gap-3 px-3 sm:px-4 xl:px-5">
          <div className="flex items-center gap-4 md:gap-8 min-w-0">
            <BrandMark size="md" />
            <nav aria-label="Primary" className="hidden md:flex items-center gap-0.5">
              {nav.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} className={clsx(
                  'flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[13px] font-medium transition-colors focus-ring',
                  pathname === href || (href !== '/' && pathname.startsWith(`/${href.split('/')[1]}`))
                    ? 'text-white bg-surface-2 border border-border'
                    : 'text-text-muted hover:text-white hover:bg-surface-2/70',
                )}>
                  <Icon aria-hidden="true" size={14} />{label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isAdminPage && <SessionIndicator compact />}
            <RewardsChip className="hidden sm:flex" />

            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-keyshortcuts="Meta+K Control+K"
              className="flex items-center justify-center w-11 h-11 sm:w-auto sm:h-auto sm:gap-2 sm:px-3 sm:py-1.5 sm:rounded-full border border-border/80 text-text-muted text-sm hover:border-border-hover hover:text-white transition-colors focus-ring"
            >
              <Search aria-hidden="true" size={16} className="sm:hidden" />
              <Command aria-hidden="true" size={14} className="hidden sm:block" />
              <span className="sr-only sm:not-sr-only">Search</span><span className="sr-only"> markets</span>
              <kbd aria-hidden="true" className="hidden lg:inline ml-1 px-1.5 py-0.5 rounded-md bg-surface-2 text-micro text-text-dim">⌘K</kbd>
            </button>

            <Link
              href="/settings"
              aria-label="Settings"
              className={clsx(
                'flex items-center justify-center w-11 h-11 sm:w-8 sm:h-8 rounded-full border border-border/80 text-text-muted hover:border-border-hover hover:text-white transition-colors focus-ring',
                pathname === '/settings' && 'text-white border-border-hover bg-surface-2',
              )}
            >
              <Settings aria-hidden="true" size={16} />
            </Link>

            {token && user && (
              <Link
                href="/profile"
                aria-label="Profile"
                className={clsx(
                  'hidden sm:flex items-center justify-center w-8 h-8 rounded-full border border-border/80 text-text-muted hover:border-border-hover hover:text-white transition-colors focus-ring',
                  pathname === '/profile' && 'text-white border-border-hover bg-surface-2',
                )}
              >
                <User aria-hidden="true" size={16} />
              </Link>
            )}

            {token && wallet && (
              <div className="hidden md:flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-surface-2 border border-border">
                {showPnlInHeader && positions.length > 0 && (
                  <span className={clsx(
                    'text-xs font-medium tabular-nums border-r border-border/50 pr-2 mr-0.5',
                    unrealizedPnl >= 0 ? 'text-green' : 'text-red',
                  )}>
                    {unrealizedPnl >= 0 ? '+' : ''}${unrealizedPnl.toFixed(2)}
                  </span>
                )}
                <span className="text-micro text-text-dim uppercase tracking-wider">pUSD</span>
                <span className="text-sm font-medium tabular-nums">
                  ${wallet.availableBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            )}

            {!token && <WalletConnectButton />}

            {token && (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  onClick={() => setMenuOpen(!menuOpen)}
                  className="flex min-h-11 items-center gap-1 pl-1 pr-1 py-1 rounded-full hover:bg-surface-2 transition-colors focus-ring sm:min-h-9"
                >
                  <AddressAvatar address={user?.walletAddress} size={28} />
                  <ChevronDown aria-hidden="true" size={14} className="text-text-muted" />
                </button>
                {menuOpen && (
                  <div role="menu" className="absolute right-0 top-full mt-2 w-48 py-1 bg-surface-2 border border-border rounded-lg shadow-xl animate-fade-in z-50">
                    <div className="px-3 py-2 border-b border-border">
                      <p className="text-sm font-medium truncate">{user?.displayName}</p>
                      <p className="text-xs text-text-dim truncate font-mono">{user?.walletAddress?.slice(0, 10)}...</p>
                      {wallet && (
                        <p className="text-xs text-text-muted mt-1 tabular-nums md:hidden">
                          pUSD ${wallet.availableBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        </p>
                      )}
                    </div>
                    {[
                      { href: '/profile', label: 'Profile', icon: User },
                      { href: '/settings', label: 'Settings', icon: Settings },
                    ].map(({ href, label, icon: Icon }) => (
                      <Link key={href} href={href} onClick={() => setMenuOpen(false)} className="flex items-center gap-2 px-3 py-2 text-sm text-text-muted hover:text-white hover:bg-surface-3 transition-colors sm:hidden">
                        <Icon aria-hidden="true" size={14} />{label}
                      </Link>
                    ))}
                    <button type="button" onClick={handleLogout} className="flex items-center gap-2 px-3 py-2 text-sm text-red w-full hover:bg-surface-3 transition-colors">
                      <LogOut aria-hidden="true" size={14} />Disconnect
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      <CommandPalette />
    </>
  );
}
