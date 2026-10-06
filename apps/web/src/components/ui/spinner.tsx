import clsx from 'clsx';

export function Spinner({ size = 'md', tone = 'muted', className }: {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'muted' | 'current' | 'brand';
  className?: string;
}) {
  return <span aria-hidden="true" className={clsx(
    'inline-block shrink-0 rounded-full animate-spin border-2',
    size === 'sm' && 'w-3.5 h-3.5',
    size === 'md' && 'w-6 h-6',
    size === 'lg' && 'w-8 h-8',
    tone === 'muted' && 'border-border border-t-white',
    tone === 'current' && 'border-current border-t-transparent',
    tone === 'brand' && 'border-brand border-t-transparent',
    className,
  )} />;
}
