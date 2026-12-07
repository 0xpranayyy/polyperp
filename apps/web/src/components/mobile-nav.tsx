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
    <nav aria-label="Primary mobile" className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] md:hidden">
      <div
        // Column count follows the link list: with Rewards off there are five
        // links, and a hard-coded sixth column left a dead slot on the right.
        style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}
        className="pointer-events-auto relative mx-auto grid h-[3.75rem] max-w-[34rem] items-stretch rounded-full border border-white/[0.14] bg-[linear-gradient(180deg,rgba(35,38,42,0.82),rgba(12,13,15,0.86))] p-1 shadow-[0_10px_34px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl supports-[backdrop-filter]:bg-[linear-gradient(180deg,rgba(35,38,42,0.68),rgba(12,13,15,0.74))]">
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
        {links.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href !== '/markets' && pathname.startsWith(href.split('/')[1] ? `/${href.split('/')[1]}` : href));
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              title={label}
              className={clsx(
                'relative isolate flex min-w-0 flex-col items-center justify-center gap-[3px] rounded-full text-[9px] font-semibold leading-none tracking-[0.01em] transition-[background-color,color,box-shadow,transform] duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-lime-300 motion-reduce:transition-none min-[390px]:text-[10px]',
                active
                  ? 'bg-[linear-gradient(180deg,rgba(201,255,43,0.16),rgba(201,255,43,0.07))] text-[#d7ff65] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_20px_rgba(190,255,40,0.08)]'
                  : 'text-white/60 hover:bg-white/[0.06] hover:text-white/90 active:scale-[0.97]',
              )}
            >
              <Icon aria-hidden="true" className="shrink-0" size={20} strokeWidth={active ? 2.15 : 1.9} />
              <span className="max-w-full truncate">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
