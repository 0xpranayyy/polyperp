import * as React from 'react';
import clsx from 'clsx';

export function Input({ label, id, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  return <div>{label && <label htmlFor={inputId} className="text-xs text-text-muted mb-1.5 block">{label}</label>}
    <input id={inputId} {...props} className={clsx(
      'w-full bg-surface-2 border border-border rounded-[var(--radius-control)] px-3.5 py-2.5 text-sm text-white',
      'placeholder:text-text-dim transition-colors focus:outline-none focus:border-brand/50 focus:ring-1 focus:ring-brand/20 focus-ring',
      className,
    )} />
  </div>;
}
