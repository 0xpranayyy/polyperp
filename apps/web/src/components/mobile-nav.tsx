'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { LayoutGrid, TrendingUp, Wallet, History, PieChart, Trophy } from 'lucide-react';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { getFeatureFlags } from '@/lib/feature-flags';
import { useNavMode } from '@/hooks/use-nav-mode';

const links = [
  { href: '/markets', label: 'Markets', icon: LayoutGrid },
  { href: DEFAULT_TRADE_HREF, label: 'Trade', icon: TrendingUp },
  { href: '/portfolio', label: 'Portfolio', icon: PieChart },
  { href: '/history', label: 'History', icon: History },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
  ...(getFeatureFlags().rewards ? [{ href: '/rewards', label: 'Rewards', icon: Trophy }] : []),
];

export function MobileNav() {
  const pathname = usePathname();
  const mode = useNavMode();
  if (mode !== 'app') return null;

  return (
    <nav aria-label="Primary mobile" className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-border/80 bg-bg/90 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-stretch justify-around h-14">
        {links.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href !== '/markets' && pathname.startsWith(href.split('/')[1] ? `/${href.split('/')[1]}` : href));
          return (
            <Link
              key={href}
              href={href}
              className={clsx(
                'relative flex flex-1 flex-col items-center justify-center gap-0.5 text-xs',
                active ? 'text-white' : 'text-text-dim',
              )}
            >
              {active && (
                <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-brand" />
              )}
              <Icon aria-hidden="true" size={18} strokeWidth={active ? 2.25 : 1.75} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
