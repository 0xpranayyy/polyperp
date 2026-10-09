import * as React from 'react';
import clsx from 'clsx';
import { Spinner } from './spinner';

type Variant = 'primary' | 'secondary' | 'ghost' | 'long' | 'short' | 'danger' | 'buy' | 'sell';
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
  secondary: 'bg-white/[0.04] text-white border border-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] hover:bg-white/[0.07] hover:border-white/[0.16]',
  ghost: 'bg-transparent text-text-muted hover:text-white hover:bg-white/[0.05]',
  long: 'bg-gradient-to-b from-green/[0.16] to-green/[0.08] text-green border border-green/30 hover:from-green/[0.22] hover:to-green/[0.12] hover:border-green/45',
  short: 'bg-gradient-to-b from-red/[0.16] to-red/[0.08] text-red border border-red/30 hover:from-red/[0.22] hover:to-red/[0.12] hover:border-red/45',
  danger: 'bg-red text-white shadow-[0_6px_24px_-12px_rgba(255,82,82,0.7)] hover:brightness-110',
  /** Solid side-coloured submit buttons for the order ticket. */
  buy: 'bg-gradient-to-b from-[#1bf08a] to-green text-black font-semibold shadow-[0_8px_28px_-12px_rgba(0,230,118,0.75)] hover:brightness-105',
  sell: 'bg-gradient-to-b from-[#ff6b6b] to-red text-white font-semibold shadow-[0_8px_28px_-12px_rgba(255,82,82,0.75)] hover:brightness-105',
};
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-6 text-[0.95rem]',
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
