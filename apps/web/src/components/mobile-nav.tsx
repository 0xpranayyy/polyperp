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
    <nav aria-label="Primary mobile" className="pointer-events-none md:hidden fixed bottom-0 inset-x-0 z-50 px-3 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
      <div className="pointer-events-auto mx-auto grid h-[3.75rem] max-w-[34rem] grid-cols-6 items-stretch rounded-2xl border border-white/[0.11] bg-[#101112]/95 p-1 shadow-[0_12px_40px_rgba(0,0,0,0.48)] backdrop-blur-2xl">
        {links.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href !== '/markets' && pathname.startsWith(href.split('/')[1] ? `/${href.split('/')[1]}` : href));
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={clsx(
                'relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-lime-300',
                active ? 'bg-white/[0.09] text-lime-300' : 'text-white/55 active:bg-white/[0.06] active:text-white/90',
              )}
            >
              <Icon aria-hidden="true" size={18} strokeWidth={active ? 2.25 : 1.8} />
              <span className="max-w-full truncate">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
