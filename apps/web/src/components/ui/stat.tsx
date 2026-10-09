import clsx from 'clsx';
import { Num } from './num';

export function Stat({ label, value, sub, positive, className, size = 'md' }: {
  label: string;
  value: string;
  sub?: string;
  positive?: boolean;
  className?: string;
  /** `md` for KPI cards; `sm` for dense strips such as the market header. */
  size?: 'sm' | 'md';
}) {
  return (
    <div className={clsx('min-w-0', className)}>
      <p className={clsx(
        'truncate',
        size === 'md' ? 'text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim mb-1.5' : 'text-xs text-text-muted mb-0.5',
      )}>{label}</p>
      <Num as="p" className={clsx(
        'truncate',
        size === 'md' ? 'font-data text-lg sm:text-xl font-semibold tracking-tight' : 'text-sm font-medium',
        positive === true && 'text-green',
        positive === false && 'text-red',
      )}>
        {value}
      </Num>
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
        <p className="text-label leading-tight text-text-muted">{label}</p>
        {sub && <p className="text-micro leading-tight text-text-dim mt-0.5">{sub}</p>}
      </div>
      <Num as="p" className={clsx(
        'text-xs font-medium text-right shrink-0',
        positive === true && 'text-green',
        positive === false && 'text-red',
      )}>
        {value}
      </Num>
    </div>
  );
}
