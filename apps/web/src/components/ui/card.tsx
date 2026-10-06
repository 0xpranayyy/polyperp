import clsx from 'clsx';

export function Card({ children, className, padding = true }: {
  children: React.ReactNode;
  className?: string;
  padding?: boolean;
}) {
  return <div className={clsx('bg-surface border border-border rounded-2xl', padding && 'p-4', className)}>{children}</div>;
}
