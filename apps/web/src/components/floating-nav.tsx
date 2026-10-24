'use client';

import Link from 'next/link';
import { Button } from '@/components/ui';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { usePrivy } from '@privy-io/react-auth';
import {
  LayoutGrid,
  TrendingUp,
  Wallet,
  Settings,
  PieChart,
  History,
  Search,
  Menu,
  X,
  Trophy,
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

const NAV_LINKS = [
  { href: '/markets', label: 'Markets', icon: LayoutGrid },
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
  const router = useRouter();
  const { authenticated, logout: privyLogout } = usePrivy();
  const token = useStore((s) => s.token);
  const { showPnlInHeader } = useDisplaySettings();
  const logout = useStore((s) => s.logout);
  const setCommandOpen = useStore((s) => s.setCommandOpen);
  const refreshWallet = useStore((s) => s.refreshWallet);

  const [scrolled, setScrolled] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const isAuthPage = pathname.startsWith('/auth') || pathname.startsWith('/onboarding');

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
    void (async () => {
      if (authenticated) await privyLogout();
      logout();
      router.push('/');
    })();
  };

  return (
    <>
      <header className="fixed top-0 inset-x-0 z-50 pointer-events-none px-4 sm:px-6 pt-[calc(1.25rem+env(safe-area-inset-top)+var(--ops-banner-h,0px))]">
        <div
          className={clsx(
            'floating-nav pointer-events-auto mx-auto max-w-[1200px] transition-all duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)]',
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
                <Link
                  key={href}
                  href={href}
                  className={clsx(
                    'px-3 2xl:px-3.5 py-1.5 rounded-full text-data font-medium transition-colors duration-300',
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
              <RewardsChip className="hidden xl:flex" />
              <NotificationBell />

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

              {token ? (
                <>
                  <div className="hidden sm:block">
                    <AccountMenu onLogout={handleLogout} showPnl={showPnlInHeader} />
                  </div>
                  <div className="hidden sm:block"><DepositButton /></div>
                </>
              ) : (
                <>
                  <Link
                    href="/settings"
                    aria-label="Settings"
                    className={clsx(
                      'hidden md:flex items-center justify-center w-8 h-8 rounded-full border border-white/[0.08] text-text-muted hover:text-white hover:bg-white/[0.04] transition-all duration-300 focus-ring',
                      pathname === '/settings' && 'text-white bg-white/[0.08]',
                    )}
                  >
                    <Settings aria-hidden="true" size={15} />
                  </Link>
                  <div className="hidden sm:block">
                    <WalletConnectButton />
                  </div>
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
                className="lg:hidden flex items-center justify-center w-9 h-9 rounded-full border border-white/[0.08] text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors focus-ring"
              >
                {mobileNavOpen ? <X aria-hidden="true" size={18} /> : <Menu aria-hidden="true" size={18} />}
              </button>
            </div>
          </div>

          {mobileNavOpen && (
            <div id="app-mobile-menu" className="lg:hidden border-t border-white/[0.08] animate-fade-in max-h-[calc(100dvh-6rem)] overflow-y-auto">
              <nav className="px-3 pt-3 pb-2 grid grid-cols-2 gap-1" aria-label="Mobile">
                {NAV_LINKS.map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    aria-current={navActive(pathname, href) ? 'page' : undefined}
                    className={clsx(
                      'flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm transition-colors',
                      navActive(pathname, href) ? 'bg-white/[0.08] text-white' : 'text-text-muted hover:bg-white/[0.04]',
                    )}
                  >
                    <Icon aria-hidden="true" size={15} />
                    {label}
                  </Link>
                ))}
                <button type="button" onClick={() => { setMobileNavOpen(false); setCommandOpen(true); }}
                  className="col-span-2 flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm text-text-muted hover:bg-white/[0.04] text-left">
                  <Search aria-hidden="true" size={15} />Search markets
                </button>
              </nav>
              {token ? (
                <div className="border-t border-white/[0.08] sm:hidden">
                  <AccountPanel compact onNavigate={() => setMobileNavOpen(false)} onLogout={() => { setMobileNavOpen(false); handleLogout(); }} />
                  <div className="px-3 pb-3"><DepositButton className="w-full justify-center" /></div>
                </div>
              ) : (
                <div className="border-t border-white/[0.08] px-3 py-3 grid gap-2">
                  <WalletConnectButton className="w-full min-h-[44px]" />
                  <Button asChild size="md" className="h-10">
                    <Link href={DEFAULT_TRADE_HREF}>Open The Terminal</Link>
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
    </>
  );
}
