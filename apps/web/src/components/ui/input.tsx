import * as React from 'react';
import clsx from 'clsx';

/**
 * Text input with an optional label, hint and trailing unit (e.g. "pUSD").
 * Focus shows a soft brand glow; invalid inputs (aria-invalid) turn red.
 */
export function Input({ label, hint, suffix, id, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  hint?: string;
  suffix?: React.ReactNode;
}) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  return <div>
    {label && <label htmlFor={inputId} className="text-xs text-text-muted mb-1.5 block">{label}</label>}
    <div className="relative">
      <input id={inputId} aria-describedby={hintId} {...props} className={clsx(
        // 16px on phones: iOS zooms the page into any input set smaller.
        'w-full h-11 md:h-10 bg-white/[0.03] border border-white/[0.09] rounded-[var(--radius-control)] px-3.5 text-base md:text-sm text-white tabular-nums',
        'placeholder:text-text-dim transition-[border-color,box-shadow,background-color] duration-200',
        'hover:border-white/[0.16] focus:outline-none focus:border-brand/50 focus:bg-white/[0.05] focus:shadow-[0_0_0_4px_rgba(201,255,51,0.08)]',
        'aria-[invalid=true]:border-red/60 aria-[invalid=true]:focus:shadow-[0_0_0_4px_rgba(255,82,82,0.1)]',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        suffix ? 'pr-14' : undefined,
        className,
      )} />
      {suffix && <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-text-dim">{suffix}</span>}
    </div>
    {hint && <p id={hintId} className="mt-1.5 text-micro text-text-dim">{hint}</p>}
  </div>;
}
