import clsx from 'clsx';

export function Badge({ children, variant = 'default' }: {
  children: React.ReactNode;
  variant?: 'default' | 'green' | 'red';
}) {
  return (
    <span className={clsx(
      'inline-flex min-h-6 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-none tracking-[0.01em]',
      variant === 'default' && 'border-white/[0.08] bg-white/[0.035] text-text-muted',
      variant === 'green' && 'border-green/20 bg-green/[0.08] text-green',
      variant === 'red' && 'border-red/20 bg-red/[0.08] text-red',
    )}>
      {children}
    </span>
  );
}
