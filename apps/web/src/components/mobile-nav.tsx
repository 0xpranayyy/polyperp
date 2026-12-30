'use client';

import { FundingNavItem } from './funding/terminal-funding';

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
    <nav aria-label="Primary mobile" className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] md:hidden">
      <div
        // Column count follows the link list: with Rewards off there are five
        // links, and a hard-coded sixth column left a dead slot on the right.
        style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}
        className="pointer-events-auto relative mx-auto grid h-[3.65rem] max-w-[34rem] items-stretch rounded-xl border border-border bg-surface/95 p-1 shadow-float backdrop-blur-xl">
        {links.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href !== '/markets' && pathname.startsWith(href.split('/')[1] ? `/${href.split('/')[1]}` : href));
          return (
            <FundingNavItem
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              title={label}
              className={clsx(
                'relative isolate flex min-w-0 flex-col items-center justify-center gap-[3px] rounded-lg text-[9px] font-medium leading-none tracking-[0.01em] transition-[background-color,color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-brand motion-reduce:transition-none min-[390px]:text-[10px]',
                active
                  ? 'bg-surface-3 text-brand'
                  : 'text-text-muted hover:bg-white/[0.04] hover:text-white',
              )}
            >
              <Icon aria-hidden="true" className="shrink-0" size={20} strokeWidth={active ? 2.15 : 1.9} />
              <span className="max-w-full truncate">{label}</span>
            </FundingNavItem>
          );
        })}
      </div>
    </nav>
  );
}
