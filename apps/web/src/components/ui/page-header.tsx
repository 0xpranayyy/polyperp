import type { ReactNode } from 'react';

/** Consistent page title block: optional eyebrow, title, description and right-aligned actions. */
export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-col gap-4 border-b border-border pb-5 sm:mb-7 sm:flex-row sm:items-end sm:justify-between sm:gap-8 sm:pb-6">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-text-dim">{eyebrow}</p>
        )}
        <h1 className="text-[1.8rem] font-semibold leading-[1.1] tracking-[-0.035em] sm:text-[2rem]">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-[0.9rem] leading-relaxed text-text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pb-0.5">{actions}</div>}
    </header>
  );
}
