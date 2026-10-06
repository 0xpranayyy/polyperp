'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { usePrivy } from '@privy-io/react-auth';
import {
  LayoutGrid,
  TrendingUp,
  Wallet,
  Settings,
  User,
  Command,
  LogOut,
  ChevronDown,
  PieChart,
  History,
  Search,
  Menu,
  X,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { WalletConnectButton } from './wallet-connect-button';
import { SessionIndicator } from './session-indicator';
import { NavBrandMark } from '@/components/brand/logo';
import { useDisplaySettings } from '@/hooks/use-display-settings';

const NAV_LINKS = [
  { href: '/markets', label: 'Markets', icon: LayoutGrid },
  { href: DEFAULT_TRADE_HREF, label: 'Trade', icon: TrendingUp },
  { href: '/portfolio', label: 'Portfolio', icon: PieChart },
  { href: '/history', label: 'History', icon: History },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
];

function navActive(pathname: string, href: string) {
  if (href === '/markets') return pathname === '/markets';
  const seg = href.split('/')[1];
  return pathname === href || (seg ? pathname.startsWith(`/${seg}`) : false);
}

export function FloatingNav() {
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

  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isAuthPage = pathname.startsWith('/auth') || pathname.startsWith('/onboarding');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandOpen(true);
      }
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setMobileNavOpen(false);
      }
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

  useEffect(() => {
    if (token) refreshWallet();
  }, [token, refreshWallet]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  if (isAuthPage) return null;

  const initials = user?.displayName?.slice(0, 2).toUpperCase() ?? '?';
  const unrealizedPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0);

  const handleLogout = () => {
    logout();
    if (authenticated) void privyLogout();
    setMenuOpen(false);
    router.push('/');
  };

  return (
    <>
      <header className="fixed top-0 inset-x-0 z-50 pointer-events-none px-4 sm:px-6 pt-5">
        <div
          className={clsx(
            'floating-nav pointer-events-auto mx-auto max-w-[1200px] transition-all duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)]',
            scrolled ? 'floating-nav--scrolled' : 'floating-nav--top',
          )}
        >
          <div className="flex items-center justify-between gap-3 px-3 sm:px-5 h-12 sm:h-[3.25rem]">
            <div className="flex items-center min-w-0 shrink-0">
              <NavBrandMark />
            </div>

            <nav className="hidden lg:flex items-center justify-center gap-0.5 flex-1 px-4" aria-label="Main">
              {NAV_LINKS.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  className={clsx(
                    'px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors duration-300',
                    navActive(pathname, href)
                      ? 'text-white bg-white/[0.08]'
                      : 'text-text-muted hover:text-white hover:bg-white/[0.05]',
                  )}
                >
                  {label}
                </Link>
              ))}
            </nav>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <SessionIndicator compact />

              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                aria-label="Search markets"
                className="hidden sm:flex items-center gap-2 h-8 px-2.5 rounded-full border border-white/[0.08] text-text-muted text-xs hover:text-white hover:border-white/[0.14] hover:bg-white/[0.04] transition-all duration-300"
              >
                <Search aria-hidden="true" size={14} />
                <span className="hidden xl:inline">Search</span>
                <kbd className="hidden xl:inline px-1.5 py-0.5 rounded-md bg-white/[0.06] text-[10px] text-text-dim">⌘K</kbd>
              </button>

              <Link
                href="/settings"
                aria-label="Settings"
                className={clsx(
                  'hidden md:flex items-center justify-center w-8 h-8 rounded-full border border-white/[0.08] text-text-muted hover:text-white hover:bg-white/[0.04] transition-all duration-300',
                  pathname === '/settings' && 'text-white bg-white/[0.08]',
                )}
              >
                <Settings aria-hidden="true" size={15} />
              </Link>

              {token && wallet && (
                <div className="hidden xl:flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                  {showPnlInHeader && positions.length > 0 && (
                    <span
                      className={clsx(
                        'text-[11px] font-medium tabular-nums border-r border-white/[0.08] pr-2',
                        unrealizedPnl >= 0 ? 'text-green' : 'text-red',
                      )}
                    >
                      {unrealizedPnl >= 0 ? '+' : ''}${unrealizedPnl.toFixed(2)}
                    </span>
                  )}
                  <span className="text-sm font-medium tabular-nums">
                    ${wallet.availableBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </span>
                </div>
              )}

              {!token && (
                <div className="hidden sm:block">
                  <WalletConnectButton />
                </div>
              )}

              {token && (
                <div className="relative hidden sm:block" ref={menuRef}>
                  <button
                    type="button"
                    aria-expanded={menuOpen}
                    aria-haspopup="menu"
                    onClick={() => setMenuOpen(!menuOpen)}
                    className="flex items-center gap-1 pl-1 pr-1 py-1 rounded-full hover:bg-white/[0.06] transition-colors duration-300"
                  >
                    <div className="w-7 h-7 rounded-full bg-white/[0.06] border border-white/[0.1] flex items-center justify-center text-[10px] font-bold">
                      {initials}
                    </div>
                    <ChevronDown aria-hidden="true" size={14} className="text-text-muted" />
                  </button>
                  {menuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-[calc(100%+8px)] w-48 py-1 floating-nav-dropdown animate-fade-in z-50"
                    >
                      <div className="px-3 py-2 border-b border-white/[0.08]">
                        <p className="text-sm font-medium truncate">{user?.displayName}</p>
                        <p className="text-xs text-text-dim truncate font-mono">{user?.walletAddress?.slice(0, 10)}…</p>
                      </div>
                      <Link
                        href="/profile"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 px-3 py-2 text-sm text-text-muted hover:text-white hover:bg-white/[0.04]"
                      >
                        <User aria-hidden="true" size={14} />
                        Profile
                      </Link>
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="flex items-center gap-2 px-3 py-2 text-sm text-red w-full hover:bg-white/[0.04]"
                      >
                        <LogOut aria-hidden="true" size={14} />
                        Disconnect
                      </button>
                    </div>
                  )}
                </div>
              )}

              <Link
                href={DEFAULT_TRADE_HREF}
                className="hidden sm:inline-flex items-center justify-center h-8 sm:h-9 px-4 sm:px-5 text-xs sm:text-sm font-medium rounded-full bg-white text-black hover:bg-neutral-200 transition-colors duration-300"
              >
                Trade
              </Link>

              <button
                type="button"
                aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileNavOpen}
                onClick={() => setMobileNavOpen(!mobileNavOpen)}
                className="lg:hidden flex items-center justify-center w-9 h-9 rounded-full border border-white/[0.08] text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors"
              >
                {mobileNavOpen ? <X aria-hidden="true" size={18} /> : <Menu aria-hidden="true" size={18} />}
              </button>
            </div>
          </div>

          {mobileNavOpen && (
            <nav
              className="lg:hidden border-t border-white/[0.08] px-3 py-3 grid grid-cols-2 gap-1 animate-fade-in"
              aria-label="Mobile"
            >
              {NAV_LINKS.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className={clsx(
                    'flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm transition-colors',
                    navActive(pathname, href) ? 'bg-white/[0.08] text-white' : 'text-text-muted hover:bg-white/[0.04]',
                  )}
                >
                  <Icon size={15} />
                  {label}
                </Link>
              ))}
              {!token && (
                <div className="col-span-2 pt-2 px-1">
                  <WalletConnectButton />
                </div>
              )}
              <Link
                href={DEFAULT_TRADE_HREF}
                className="col-span-2 mt-1 flex items-center justify-center h-10 rounded-full bg-white text-black text-sm font-medium"
              >
                Trade now
              </Link>
            </nav>
          )}
        </div>
      </header>
    </>
  );
}
