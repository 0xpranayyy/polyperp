import clsx from 'clsx';

export function Card({
  children,
  className,
  padding = true,
}: {
  children: React.ReactNode;
  className?: string;
  padding?: boolean;
}) {
  return (
    <div
      className={clsx(
        'bg-surface border border-border rounded-2xl',
        padding && 'p-4',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Stat({ label, value, sub, positive, className }: {
  label: string;
  value: string;
  sub?: string;
  positive?: boolean;
  className?: string;
}) {
  return (
    <div className={clsx('min-w-0', className)}>
      <p className="text-xs text-text-muted mb-0.5 truncate">{label}</p>
      <p className={clsx(
        'text-sm font-medium tabular-nums truncate',
        positive === true && 'text-green',
        positive === false && 'text-red',
      )}>
        {value}
      </p>
      {sub && <p className="text-xs text-text-dim mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

export function StatRow({ label, value, sub, positive }: {
  label: string;
  value: string;
  sub?: string;
  positive?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 min-w-0">
      <div className="min-w-0 shrink">
        <p className="text-[11px] leading-tight text-text-muted">{label}</p>
        {sub && <p className="text-[10px] leading-tight text-text-dim mt-0.5">{sub}</p>}
      </div>
      <p className={clsx(
        'text-xs font-medium tabular-nums text-right shrink-0',
        positive === true && 'text-green',
        positive === false && 'text-red',
      )}>
        {value}
      </p>
    </div>
  );
}

export function Badge({ children, variant = 'default' }: {
  children: React.ReactNode;
  variant?: 'default' | 'green' | 'red';
}) {
  return (
    <span className={clsx(
      'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium',
      variant === 'default' && 'bg-surface-2 text-text-muted',
      variant === 'green' && 'bg-green/10 text-green',
      variant === 'red' && 'bg-red/10 text-red',
    )}>
      {children}
    </span>
  );
}

export function Divider() {
  return <div className="h-px bg-border w-full" />;
}

export function Input({
  label,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <div>
      {label && <label className="text-xs text-text-muted mb-1.5 block">{label}</label>}
      <input
        {...props}
        className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2.5 text-sm text-white placeholder:text-text-dim focus:outline-none focus:border-brand/50 focus:ring-1 focus:ring-brand/20 transition-colors"
      />
    </div>
  );
}

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex gap-1 p-1 bg-surface-2 rounded-full border border-border" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={clsx(
            'px-4 py-1.5 rounded-full text-sm font-medium transition-all',
            active === tab.id
              ? 'bg-white text-black'
              : 'text-text-muted hover:text-white',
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
            'flex-1 min-w-[4.5rem] py-2.5 px-2 text-xs font-medium transition-colors whitespace-nowrap',
            active === tab.id ? 'text-white border-b-2 border-brand' : 'text-text-muted hover:text-white',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
