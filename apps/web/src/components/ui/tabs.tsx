import clsx from 'clsx';

/**
 * Segmented control. Track uses the control radius; segments sit 4px inside it
 * with a radius 4px smaller, so the curves stay concentric.
 */
export function Tabs({
  tabs,
  active,
  onChange,
  fill = false,
  size = 'md',
  label,
}: {
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
  /** Stretch to the container with equal-width segments. */
  fill?: boolean;
  size?: 'sm' | 'md';
  label?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={clsx(
        'gap-1 p-1 bg-surface-2/90 rounded-[var(--radius-control)] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.025)]',
        fill ? 'grid' : 'inline-flex max-w-full overflow-x-auto scrollbar-none',
      )}
      style={fill ? { gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` } : undefined}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={clsx(
            'rounded-[calc(var(--radius-control)-4px)] font-medium transition-colors duration-150 focus-ring whitespace-nowrap',
            // Taller on phones so every segment is a comfortable touch target.
            size === 'sm' ? 'px-3 py-2 md:py-1 text-[13px] md:text-xs' : 'px-4 py-2 md:py-1.5 text-sm',
            active === tab.id
              ? 'bg-white/[0.09] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.075),0_1px_2px_rgba(0,0,0,0.28)]'
              : 'text-text-muted hover:text-white hover:bg-white/[0.04]',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Tabs for the header strip of a panel. Segments are inset 8px from the panel
 * edge with a radius 8px smaller than the panel, so they never collide with the
 * panel's rounded corners. Left-aligned by default; `fill` spreads them evenly.
 */
export function PanelTabs({
  tabs,
  active,
  onChange,
  className,
  fill = false,
  label,
}: {
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
  fill?: boolean;
  label?: string;
}) {
  return (
    <div className={clsx('shrink-0 border-b border-border bg-white/[0.012] p-2', className)}>
      <div role="tablist" aria-label={label} className={clsx('flex gap-1 overflow-x-auto scrollbar-none', fill && 'w-full')}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active === tab.id}
            onClick={() => onChange(tab.id)}
            className={clsx(
              'rounded-[calc(var(--radius-panel)-8px)] px-3 py-2.5 md:py-1.5 text-[13px] md:text-xs font-medium whitespace-nowrap transition-colors duration-150 focus-ring',
              fill && 'flex-1',
              active === tab.id
                ? 'bg-white/[0.08] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]'
                : 'text-text-muted hover:text-white hover:bg-white/[0.04]',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
}
