'use client';

import clsx from 'clsx';
import type { Market } from '@polyperp/shared';

export function HeroMarketChips({
  markets,
  activeId,
  onSelect,
}: {
  markets: Market[];
  activeId: string | null;
  onSelect: (market: Market) => void;
}) {
  const chips = markets.slice(0, 8);
  if (chips.length === 0) return null;

  return (
    <div className="mt-6 sm:mt-8 flex flex-col items-center gap-2.5">
      <p className="text-micro uppercase tracking-eyebrow text-text-dim">Choose a market</p>
      <div className="flex flex-wrap justify-center gap-2 max-w-lg px-1">
        {chips.map((m) => {
          const active = m.id === activeId;
          const up = (m.change24h ?? 0) >= 0;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelect(m)}
              className={clsx(
                'hero-chip min-h-[40px] px-3.5 py-2 rounded-full text-xs sm:text-sm font-medium border transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95',
                active
                  ? 'hero-chip--active border-brand/40 bg-brand/10 text-white shadow-[0_0_20px_rgba(201,255,51,0.15)]'
                  : 'border-white/[0.08] bg-white/[0.03] text-text-muted hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white',
              )}
            >
              <span className="flex items-center gap-2">
                {m.symbol}
                <span
                  className={clsx(
                    'text-micro tabular-nums font-normal',
                    up ? 'text-green' : 'text-red',
                  )}
                >
                  {(m.change24h ?? 0) >= 0 ? '+' : ''}
                  {(m.change24h ?? 0).toFixed(1)}%
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
