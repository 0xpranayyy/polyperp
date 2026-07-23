'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Menu, X } from 'lucide-react';
import { BrandMark } from '@/components/brand/logo';
import { WalletConnectButton } from './wallet-connect-button';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { isMarketingRoute } from '@/lib/app-shell';

const ANCHOR_LINKS = [
  { hash: '#features', label: 'Features' },
  { hash: '#faq', label: 'FAQ' },
];

function anchorHref(pathname: string, hash: string) {
  return isMarketingRoute(pathname) ? hash : `/${hash}`;
}

export function MarketingNav() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  return (
    <header className="fixed top-0 inset-x-0 z-50 pointer-events-none px-4 sm:px-6 pt-5">
      <div
        className={clsx(
          'floating-nav pointer-events-auto mx-auto max-w-[1200px] transition-all duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)]',
          scrolled ? 'floating-nav--scrolled' : 'floating-nav--top',
        )}
      >
        <div className="flex items-center justify-between gap-3 px-3 sm:px-5 h-12 sm:h-[3.25rem]">
          <BrandMark size="sm" showWordmark={false} className="sm:hidden" />
          <BrandMark size="md" className="hidden sm:flex" />

          <nav className="hidden md:flex items-center gap-1" aria-label="Marketing">
            {ANCHOR_LINKS.map(({ hash, label }) => (
              <Link
                key={hash}
                href={anchorHref(pathname, hash)}
                className="px-3.5 py-1.5 rounded-full text-[13px] font-medium text-text-muted hover:text-white hover:bg-white/[0.05] transition-colors duration-300"
              >
                {label}
              </Link>
            ))}
            <Link
              href="/markets"
              className="px-3.5 py-1.5 rounded-full text-[13px] font-medium text-text-muted hover:text-white hover:bg-white/[0.05] transition-colors duration-300"
            >
              Markets
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <WalletConnectButton variant="primary" label="Get started" />
            <button
              type="button"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
              className="md:hidden flex items-center justify-center w-9 h-9 rounded-full border border-white/[0.08] text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors"
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            className="md:hidden border-t border-white/[0.08] px-3 py-3 flex flex-col gap-1 animate-fade-in"
            aria-label="Marketing mobile"
          >
            {ANCHOR_LINKS.map(({ hash, label }) => (
              <Link
                key={hash}
                href={anchorHref(pathname, hash)}
                className="px-3 py-2.5 rounded-xl text-sm text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors"
              >
                {label}
              </Link>
            ))}
            <Link
              href="/markets"
              className="px-3 py-2.5 rounded-xl text-sm text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors"
            >
              Markets
            </Link>
            <Link
              href={DEFAULT_TRADE_HREF}
              className="px-3 py-2.5 rounded-xl text-sm text-text-muted hover:text-white hover:bg-white/[0.04] transition-colors"
            >
              Trade
            </Link>
            <div className="pt-2">
              <WalletConnectButton variant="primary" label="Get started" className="w-full min-h-[44px]" />
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
