'use client';

import Link from 'next/link';
import clsx from 'clsx';

const TABS = [
  { id: 'positions', label: 'Positions', href: '/portfolio' },
  { id: 'open', label: 'Open', href: '/orders' },
  { id: 'funding', label: 'Funding', href: '/history?tab=funding' },
  { id: 'history', label: 'History', href: '/history' },
] as const;

export function AccountActivityTabs({ active, compact = false }: { active: (typeof TABS)[number]['id']; compact?: boolean }) {
  return (
    <nav aria-label="Account activity" className={clsx('inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-surface-1 p-1', !compact && 'mb-5')}>
      {TABS.map((tab) => (
        <Link key={tab.id} href={tab.href} aria-current={active === tab.id ? 'page' : undefined}
          className={clsx('whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-ring sm:px-4',
            active === tab.id ? 'bg-white/[0.1] text-white' : 'text-text-muted hover:bg-white/[0.04] hover:text-white')}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
