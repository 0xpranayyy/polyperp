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
  primary: 'bg-brand text-black shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] hover:brightness-105',
  secondary: 'bg-white/[0.035] text-white border border-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.045)] hover:bg-white/[0.065] hover:border-white/[0.16]',
  ghost: 'bg-transparent text-text-muted hover:text-white hover:bg-white/[0.05]',
  long: 'bg-green/[0.1] text-green border border-green/25 hover:bg-green/[0.15] hover:border-green/40',
  short: 'bg-red/[0.1] text-red border border-red/25 hover:bg-red/[0.15] hover:border-red/40',
  danger: 'bg-red text-black shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] hover:brightness-110',
  /** Solid side-coloured submit buttons for the order ticket. */
  buy: 'bg-green text-black font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] hover:brightness-105',
  sell: 'bg-red text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:brightness-105',
};
const sizes: Record<Size, string> = {
  // Compact controls keep their desktop density while remaining comfortable
  // to tap on phones.
  sm: 'h-11 px-3 text-xs md:h-8',
  md: 'h-11 px-4 text-sm md:h-10',
  lg: 'h-12 px-6 text-[0.95rem]',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', className, children, disabled, loading = false, asChild = false, iconOnly = false, ...props }, ref,
) {
  if (iconOnly && !props['aria-label']) {
    throw new Error('Button with iconOnly requires an aria-label.');
  }
  const classes = clsx(
    'inline-flex items-center justify-center gap-2 font-medium rounded-[var(--radius-control)] transition-[background-color,border-color,color,box-shadow,filter,transform] duration-150 active:scale-[0.985]',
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
