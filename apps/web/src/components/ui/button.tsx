import * as React from 'react';
import clsx from 'clsx';
import { Spinner } from './spinner';

type Variant = 'primary' | 'secondary' | 'ghost' | 'long' | 'short' | 'danger';
type Size = 'sm' | 'md' | 'lg';
type ButtonOptions = {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  asChild?: boolean;
};
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & ButtonOptions & (
  | { iconOnly: true; 'aria-label': string }
  | { iconOnly?: false; 'aria-label'?: string }
);

const variants: Record<Variant, string> = {
  primary: 'bg-brand text-black shadow-[0_6px_24px_-12px_rgba(201,255,51,0.65)] hover:brightness-105 hover:shadow-[0_8px_28px_-10px_rgba(201,255,51,0.72)]',
  secondary: 'bg-surface-2 text-white border border-border hover:border-border-hover',
  ghost: 'bg-transparent text-text-muted hover:text-white hover:bg-surface-2',
  long: 'bg-green/10 text-green border border-green/30 hover:bg-green/20',
  short: 'bg-red/10 text-red border border-red/30 hover:bg-red/20',
  danger: 'bg-red text-white hover:bg-red/90',
};
const sizes: Record<Size, string> = {
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-4 py-2 text-sm',
  lg: 'px-6 py-3 text-base',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', className, children, disabled, loading = false, asChild = false, iconOnly = false, ...props }, ref,
) {
  if (iconOnly && !props['aria-label']) {
    throw new Error('Button with iconOnly requires an aria-label.');
  }
  const classes = clsx(
    'inline-flex items-center justify-center gap-2 font-medium rounded-[var(--radius-control)] transition-all duration-200 active:scale-[0.98]',
    'disabled:opacity-40 disabled:cursor-not-allowed focus-ring',
    iconOnly && 'aspect-square !p-0',
    variants[variant], sizes[size], className,
  );
  if (asChild) {
    const child = React.Children.only(children) as React.ReactElement<{ className?: string; children?: React.ReactNode }>;
    return React.cloneElement(child, {
      ...props,
      className: clsx(classes, child.props.className),
      'aria-busy': loading || undefined,
      children: <>{loading && <Spinner size="sm" tone="current" />}{!loading ? child.props.children : null}</>,
    } as never);
  }
  return <button ref={ref} disabled={disabled || loading} className={classes} aria-busy={loading || undefined} {...props}>
    {loading && <Spinner size="sm" tone="current" />}
    {children}
  </button>;
});
Button.displayName = 'Button';
