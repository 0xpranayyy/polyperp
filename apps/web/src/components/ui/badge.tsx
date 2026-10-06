import clsx from 'clsx';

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
