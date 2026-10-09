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
        'gap-1 p-1 bg-surface-2 rounded-[var(--radius-control)] border border-border',
        fill ? 'grid' : 'inline-flex',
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
            'rounded-[calc(var(--radius-control)-4px)] font-medium transition-all duration-200 focus-ring whitespace-nowrap',
            size === 'sm' ? 'px-3 py-1 text-xs' : 'px-4 py-1.5 text-sm',
            active === tab.id
              ? 'bg-white text-black shadow-[0_1px_8px_rgba(0,0,0,0.35)]'
              : 'text-text-muted hover:text-white hover:bg-white/[0.04]',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function PanelTabs({
  tabs,
  active,
  onChange,
  className,
}: {
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={clsx('flex border-b border-border shrink-0 overflow-x-auto', className)}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={clsx(
            'flex-1 min-w-[4.5rem] py-2.5 px-2 text-xs font-medium transition-colors whitespace-nowrap focus-ring',
            active === tab.id ? 'text-white border-b-2 border-brand' : 'text-text-muted hover:text-white',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
