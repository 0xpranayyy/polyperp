'use client';

import { FundingNavItem } from './funding/terminal-funding';

import Link from 'next/link';
import { Button } from '@/components/ui';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import {
  LayoutGrid,
  TrendingUp,
  Wallet,
  PieChart,
  History,
  Search,
  Menu,
  X,
  Trophy,
  User,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { getFeatureFlags } from '@/lib/feature-flags';
import { WalletConnectButton } from './wallet-connect-button';
import { SessionIndicator } from './session-indicator';
import { NotificationBell } from './notification-bell';
import { RewardsChip } from './rewards/rewards-chip';
import { AccountMenu, AccountPanel, DepositButton } from './account-menu';
import { NavBrandMark } from '@/components/brand/logo';
import { useDisplaySettings } from '@/hooks/use-display-settings';
import { useAccountRecovery } from '@/hooks/use-account-recovery';

const NAV_LINKS = [
  { href: '/', label: 'Markets', icon: LayoutGrid },
  { href: DEFAULT_TRADE_HREF, label: 'The Terminal', icon: TrendingUp },
  { href: '/portfolio', label: 'Portfolio', icon: PieChart },
  { href: '/history', label: 'History', icon: History },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
  ...(getFeatureFlags().rewards ? [{ href: '/rewards', label: 'Rewards', icon: Trophy }] : []),
];

function navActive(pathname: string, href: string) {
  if (href === '/markets') return pathname === '/markets';
  const seg = href.split('/')[1];
  return pathname === href || (seg ? pathname.startsWith(`/${seg}`) : false);
}

export function FloatingNav() {
  const pathname = usePathname();
  const token = useStore((s) => s.token);
  const { showPnlInHeader } = useDisplaySettings();
  const { authenticated, address, logoutOfPerpsX, disconnectWallet, switchWallet } = useAccountRecovery();
  const setCommandOpen = useStore((s) => s.setCommandOpen);
  const refreshWallet = useStore((s) => s.refreshWallet);

  const [scrolled, setScrolled] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const isAuthPage = pathname.startsWith('/auth') || pathname.startsWith('/onboarding');
  const isAdminPage = pathname === '/admin' || pathname.startsWith('/admin/');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [setCommandOpen]);

  useEffect(() => {
    if (token) refreshWallet();
  }, [token, refreshWallet]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  if (isAuthPage) return null;

  const handleLogout = () => {
    setMobileNavOpen(false);
    void logoutOfPerpsX();
  };

  return (
    <>
      <header className="sticky top-0 inset-x-0 z-50 pointer-events-none px-4 sm:px-6 pt-[calc(1.25rem+env(safe-area-inset-top))]">
        <div
          className={clsx(
            'floating-nav pointer-events-auto mx-auto w-full max-w-[1600px] transition-[background-color,border-color,box-shadow] duration-150',
            scrolled ? 'floating-nav--scrolled' : 'floating-nav--top',
          )}
          // Glass lets page content bleed through the open menu; make it solid while open.
          style={mobileNavOpen ? { background: 'rgb(8, 8, 8)' } : undefined}
        >
          <div className="flex items-center justify-between gap-3 px-3 sm:px-5 h-12 sm:h-[3.25rem]">
            <div className="flex items-center min-w-0 shrink-0">
              <NavBrandMark />
            </div>

            <nav className="hidden lg:flex items-center justify-center gap-0.5 flex-1 px-4" aria-label="Main">
              {NAV_LINKS.map(({ href, label }) => (
                <FundingNavItem
                  key={href}
                  href={href}
                  className={clsx(
                    'px-3 2xl:px-3.5 py-1.5 rounded-md text-data font-medium transition-colors duration-150 focus-ring',
                    navActive(pathname, href)
                      ? 'text-white bg-white/[0.08]'
                      : 'text-text-muted hover:text-white hover:bg-white/[0.05]',
                  )}
                >
                  {label}
                </FundingNavItem>
              ))}
            </nav>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {!isAdminPage && <SessionIndicator compact />}
              <RewardsChip className="hidden xl:flex" />
              <NotificationBell />

              {(token || authenticated) && (
                <Link
                  href={token && address ? '/profile' : '/settings'}
                  aria-label={token && address ? 'Profile' : 'Account and recovery settings'}
                  aria-current={token && address && pathname === '/profile' ? 'page' : undefined}
                  title={token && address ? 'Profile' : 'Account and recovery'}
                  className={clsx(
                    'flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.08] text-text-muted transition-colors hover:border-white/[0.14] hover:bg-white/[0.04] hover:text-white focus-ring sm:h-8 sm:w-8',
                    pathname === '/profile' && 'border-white/[0.16] bg-white/[0.08] text-white',
                  )}
                >
                  <User aria-hidden="true" size={16} />
                </Link>
              )}

              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                aria-keyshortcuts="Meta+K Control+K"
                className="hidden sm:flex items-center gap-2 h-8 px-2.5 rounded-full border border-white/[0.08] text-text-muted text-xs hover:text-white hover:border-white/[0.14] hover:bg-white/[0.04] transition-all duration-300 focus-ring"
              >
                <Search aria-hidden="true" size={14} />
                <span className="sr-only 2xl:not-sr-only">Search</span><span className="sr-only"> markets</span>
                <kbd aria-hidden="true" className="hidden 2xl:inline px-1.5 py-0.5 rounded-md bg-white/[0.06] text-micro text-text-dim">⌘K</kbd>
              </button>

              {(token || authenticated) && (
                <>
                  <div className="hidden sm:block">
                    <AccountMenu onLogout={handleLogout} onDisconnect={() => void disconnectWallet()} onSwitchWallet={() => void switchWallet()} showPnl={showPnlInHeader} />
                  </div>
                  {token && <div className="hidden sm:block"><DepositButton /></div>}
                </>
              )}

              {!token && (
                <>
                  {!authenticated && <div className="hidden sm:block">
                    <WalletConnectButton />
                  </div>}
                  {/* The Terminal is already in the nav at lg+, and pointless on the terminal itself. */}
                  {!pathname.startsWith('/trade') && (
                    // Wrapped: Button's own inline-flex would beat `hidden` on the button itself.
                    <div className="hidden sm:block lg:hidden">
                      <Button asChild size="sm" className="!h-9 !px-5 text-sm">
                        <Link href={DEFAULT_TRADE_HREF}>The Terminal</Link>
                      </Button>
                    </div>
                  )}
                </>
              )}

              <button
                type="button"
                aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileNavOpen}
                aria-controls="app-mobile-menu"
                onClick={() => setMobileNavOpen(!mobileNavOpen)}
                className="lg:hidden flex items-center justify-center w-11 h-11 rounded-full border border-white/[0.08] text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors focus-ring"
              >
                {mobileNavOpen ? <X aria-hidden="true" size={18} /> : <Menu aria-hidden="true" size={18} />}
              </button>
            </div>
          </div>

          {mobileNavOpen && (
            <div id="app-mobile-menu" className="lg:hidden border-t border-white/[0.08] animate-fade-in max-h-[calc(100dvh-6rem)] overflow-y-auto">
              <nav className="px-3 pt-3 pb-2 grid grid-cols-2 gap-1" aria-label="Mobile">
                {NAV_LINKS.map(({ href, label, icon: Icon }) => (
                  <FundingNavItem
                    key={href}
                    href={href}
                    onClick={() => setMobileNavOpen(false)}
                    aria-current={navActive(pathname, href) ? 'page' : undefined}
                    className={clsx(
                      'flex items-center gap-2 px-3 py-2.5 rounded-md text-sm transition-colors',
                      navActive(pathname, href) ? 'bg-white/[0.08] text-white' : 'text-text-muted hover:bg-white/[0.04]',
                    )}
                  >
                    <Icon aria-hidden="true" size={15} />
                    {label}
                  </FundingNavItem>
                ))}
                <button type="button" onClick={() => { setMobileNavOpen(false); setCommandOpen(true); }}
                  className="col-span-2 flex items-center gap-2 px-3 py-2.5 rounded-md text-sm text-text-muted hover:bg-white/[0.04] text-left">
                  <Search aria-hidden="true" size={15} />Search markets
                </button>
              </nav>
              <div className="border-t border-white/[0.08] sm:hidden">
                <AccountPanel compact onNavigate={() => setMobileNavOpen(false)} onLogout={handleLogout}
                  onDisconnect={() => { setMobileNavOpen(false); void disconnectWallet(); }}
                  onSwitchWallet={() => { setMobileNavOpen(false); void switchWallet(); }} />
                {token && <div className="px-3 pb-3"><DepositButton onClick={() => setMobileNavOpen(false)} className="w-full justify-center" /></div>}
                {!token && <div className="px-3 pb-3"><Button asChild size="md" className="h-10 w-full"><Link href={DEFAULT_TRADE_HREF}>Open The Terminal</Link></Button></div>}
              </div>
            </div>
          )}
        </div>
      </header>
    </>
  );
}
