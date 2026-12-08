'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  ArrowUpRight, BookOpen, ChevronDown, Command, HelpCircle, LayoutGrid, Menu, Receipt, Search, ShieldAlert, Sparkles, TrendingUp, Trophy, X,
} from 'lucide-react';
import type { Market } from '@polyperp/shared';
import { NavBrandMark } from '@/components/brand/logo';
import { CommandPalette } from './command-palette';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { isMarketingRoute } from '@/lib/app-shell';
import { getFeatureFlags } from '@/lib/feature-flags';
import { useStore } from '@/lib/store';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { MarketIcon } from '@/components/market-icon';
import { requestWalletAuthPrompt } from '@/lib/wallet-auth-prompt';

const PRIMARY_LINKS = [
  { href: '/', label: 'Markets', icon: LayoutGrid },
  { href: DEFAULT_TRADE_HREF, label: 'Terminal', icon: TrendingUp },
  ...(getFeatureFlags().rewards ? [{ href: '/rewards', label: 'Rewards', icon: Trophy }] : []),
];

const LEARN_LINKS = [
  { href: '/blog', label: 'Blog', desc: 'Product updates, guides and engineering notes', icon: BookOpen },
  { href: '/docs', label: 'Documentation', desc: 'Guides, mechanics and reference', icon: BookOpen },
  { href: '/learn#features', label: 'Features', desc: 'Order types, risk tools and the terminal', icon: Sparkles },
  { href: '/learn#faq', label: 'FAQ', desc: 'Funding, margin, wallets and sessions', icon: HelpCircle },
  { href: '/legal/fees', label: 'Fees', desc: 'Trading fees and network costs', icon: Receipt },
  { href: '/legal/risk', label: 'Risk disclosure', desc: 'Read before trading perpetuals', icon: ShieldAlert },
];

const TICKER_SYMBOLS = ['BTC-USD', 'ETH-USD'];

function resolveHref(pathname: string, href: string) {
  if (!href.startsWith('#')) return href;
  return isMarketingRoute(pathname) && pathname === '/' ? href : `/${href}`;
}

function fmtPrice(m: Market) {
  const decimals = Math.min(m.priceDecimals ?? 2, m.markPrice >= 1000 ? 0 : 2);
  return m.markPrice.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Live mark price chips. Hidden until real data arrives; never shows placeholders. */
function TickerChips({ className }: { className?: string }) {
  const markets = useStableMarkets();
  const chips = TICKER_SYMBOLS
    .map((s) => markets.find((m) => m.symbol === s))
    .filter((m): m is Market => !!m && m.markPrice > 0);
  if (!chips.length) return null;
  return (
    <div className={clsx('items-center gap-1', className)} aria-label="Live prices">
      {chips.map((m) => {
        const hasChange = m.openPrice24h != null;
        const up = m.change24h >= 0;
        return (
          <Link prefetch={false}
            key={m.id}
            href={`/trade/${m.id}`}
            className="group inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.06] hover:border-white/[0.12] transition-colors"
            title={`${m.displaySymbol ?? m.symbol} mark price`}
          >
            <MarketIcon market={m} size="xs" />
            <span className="text-micro font-semibold text-text-dim group-hover:text-text-muted">{(m.displaySymbol ?? m.symbol).split('-')[0]}</span>
            <span className="font-data text-label tabular-nums text-white">{fmtPrice(m)}</span>
            {hasChange && (
              <span className={clsx('font-data text-micro tabular-nums', up ? 'text-green' : 'text-red')}>
                {up ? '+' : ''}{m.change24h.toFixed(2)}%<span className="sr-only"> in 24 hours</span>
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

function LearnMenu({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Static id: single instance, and useId diverged between server and client here.
  const panelId = 'marketing-learn-menu';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div
      ref={ref}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node)) setOpen(false); }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          'inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-data font-medium transition-colors duration-300 focus-ring',
          open ? 'text-white bg-white/[0.06]' : 'text-text-muted hover:text-white hover:bg-white/[0.05]',
        )}
      >
        Learn
        <ChevronDown aria-hidden="true" size={14} className={clsx('transition-transform duration-300', open && 'rotate-180')} />
      </button>
      {/* pt-2 bridges the gap so hover does not drop between trigger and panel */}
      <div id={panelId} hidden={!open} className="absolute left-1/2 -translate-x-1/2 top-full pt-2 w-[22rem]">
        <ul className="floating-nav-dropdown p-2 grid gap-0.5 animate-fade-in">
          {LEARN_LINKS.map(({ href, label, desc, icon: Icon }) => (
            <li key={href}>
              <Link prefetch={false}
                href={resolveHref(pathname, href)}
                onClick={() => setOpen(false)}
                className="flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-white/[0.05] focus-ring transition-colors"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-brand">
                  <Icon aria-hidden="true" size={15} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-white">{label}</span>
                  <span className="block text-xs text-text-dim">{desc}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function MarketingNav() {
  const pathname = usePathname();
  const setCommandOpen = useStore((s) => s.setCommandOpen);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const progressRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Progress is written straight to the DOM so scrolling never re-renders the nav.
    const onScroll = () => {
      setScrolled(window.scrollY > 12);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => { setMenuOpen(false); }, [pathname]);

  // ⌘K / Ctrl+K opens market search on marketing pages too (app pages use AppShortcuts).
  // Escape closes the mobile menu, as it does in the app nav.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(true);
      } else if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setCommandOpen]);

  const isActive = (href: string) => {
    const seg = href.split('/')[1];
    return seg ? pathname.startsWith(`/${seg}`) : false;
  };

  return (
    <>
      <header className="fixed top-0 inset-x-0 z-50 pointer-events-none px-4 sm:px-6 pt-[calc(1.25rem+env(safe-area-inset-top))]">
        <div
          className={clsx(
            'floating-nav relative pointer-events-auto mx-auto max-w-[1200px] transition-all duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)]',
            scrolled ? 'floating-nav--scrolled' : 'floating-nav--top',
          )}
          // The open menu sits over the hero; glass would let bright content bleed through the links.
          style={menuOpen ? { background: 'rgb(8, 8, 8)' } : undefined}
        >
          <div className="flex items-center justify-between gap-3 px-3 sm:px-4 h-12 sm:h-[3.25rem]">
            <div className="flex items-center gap-6 min-w-0">
              <NavBrandMark />
              <nav className="hidden lg:flex items-center gap-0.5" aria-label="Marketing">
                {PRIMARY_LINKS.map(({ href, label }) => (
                  <Link prefetch={false}
                    key={href}
                    href={href}
                    aria-current={isActive(href) ? 'page' : undefined}
                    className={clsx(
                      'px-3.5 py-1.5 rounded-full text-data font-medium transition-colors duration-300 focus-ring',
                      isActive(href) ? 'text-white bg-white/[0.06]' : 'text-text-muted hover:text-white hover:bg-white/[0.05]',
                    )}
                  >
                    {label}
                  </Link>
                ))}
                <LearnMenu pathname={pathname} />
              </nav>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <TickerChips className="hidden xl:flex" />
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                aria-keyshortcuts="Meta+K Control+K"
                className="hidden md:inline-flex items-center gap-2 h-8 pl-2.5 pr-1.5 rounded-full border border-white/[0.08] text-text-muted text-xs hover:text-white hover:border-white/[0.14] hover:bg-white/[0.04] transition-all focus-ring"
              >
                <Search aria-hidden="true" size={14} />
                <span className="sr-only lg:not-sr-only">Search</span><span className="sr-only"> markets</span>
                <kbd aria-hidden="true" className="inline-flex items-center gap-0.5 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-micro text-text-dim">
                  <Command aria-hidden="true" size={10} />K
                </kbd>
              </button>
              <button
                type="button"
                onClick={requestWalletAuthPrompt}
                className="hidden md:inline-flex h-8 items-center justify-center rounded-lg border border-white/[0.14] px-3 text-xs font-semibold text-white/85 transition-colors hover:border-white/25 hover:bg-white/[0.045] hover:text-white focus-ring"
              >
                Sign in
              </button>
              <Link prefetch={false}
                href={DEFAULT_TRADE_HREF}
                className="inline-flex h-8 sm:h-9 items-center justify-center gap-1.5 rounded-lg border border-brand bg-brand px-3.5 sm:px-4 text-xs sm:text-sm font-semibold text-black transition-[filter] hover:brightness-105 focus-ring"
              >
                Start trading <ArrowUpRight aria-hidden="true" size={15} />
              </Link>
              <button
                type="button"
                aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={menuOpen}
                aria-controls="marketing-mobile-menu"
                onClick={() => setMenuOpen(!menuOpen)}
                className="lg:hidden flex items-center justify-center w-9 h-9 rounded-full border border-white/[0.08] text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors focus-ring"
              >
                {menuOpen ? <X aria-hidden="true" size={18} /> : <Menu aria-hidden="true" size={18} />}
              </button>
            </div>
          </div>

          {menuOpen && (
            <nav
              id="marketing-mobile-menu"
              className="lg:hidden border-t border-white/[0.08] px-3 py-3 animate-fade-in"
              aria-label="Marketing mobile"
            >
              <TickerChips className="flex flex-wrap pb-3 mb-2 border-b border-white/[0.06]" />
              <p className="px-3 pt-1 pb-1.5 text-micro uppercase tracking-[var(--tracking-eyebrow)] text-text-ghost">Trade</p>
              <div className="grid gap-0.5">
                {PRIMARY_LINKS.map(({ href, label, icon: Icon }) => (
                  <Link prefetch={false} key={href} href={href} aria-current={isActive(href) ? 'page' : undefined}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors">
                    <Icon aria-hidden="true" size={16} className="text-text-dim" />{label}
                  </Link>
                ))}
                <button type="button" onClick={() => { setMenuOpen(false); setCommandOpen(true); }}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors text-left">
                  <Search aria-hidden="true" size={16} className="text-text-dim" />Search markets
                </button>
              </div>
              <p className="px-3 pt-3 pb-1.5 text-micro uppercase tracking-[var(--tracking-eyebrow)] text-text-ghost">Learn</p>
              <div className="grid grid-cols-2 gap-0.5">
                {LEARN_LINKS.map(({ href, label, icon: Icon }) => (
                  <Link prefetch={false} key={href} href={resolveHref(pathname, href)} onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors">
                    <Icon aria-hidden="true" size={15} className="text-text-dim" />{label}
                  </Link>
                ))}
              </div>
              <p className="flex items-center gap-1.5 px-1 pt-3 text-micro text-text-dim">
                <BookOpen aria-hidden="true" size={12} />Trading perpetuals carries a high risk of loss.
              </p>
            </nav>
          )}

          {/* Scroll progress hairline */}
          <div aria-hidden="true" className="absolute inset-x-6 bottom-0 h-px overflow-hidden">
            <div
              ref={progressRef}
              className="h-full origin-left bg-gradient-to-r from-transparent via-brand/70 to-brand motion-reduce:hidden"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
        </div>
      </header>
      <CommandPalette />
    </>
  );
}
