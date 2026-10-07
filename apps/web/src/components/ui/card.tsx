import clsx from 'clsx';

export function Card({ children, className, padding = true }: {
  children: React.ReactNode;
  className?: string;
  padding?: boolean;
}) {
  return <div className={clsx('bg-surface border border-border rounded-[var(--radius-panel)]', padding && 'p-4', className)}>{children}</div>;
}
