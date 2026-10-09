import type { ReactNode } from 'react';

/** Consistent page title block: optional eyebrow, title, description and right-aligned actions. */
export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1.5 text-sm text-text-dim">{eyebrow}</p>
        )}
        <h1 className="text-[1.75rem] sm:text-3xl font-semibold tracking-[-0.02em] leading-tight">{title}</h1>
        {description && <p className="mt-1.5 max-w-xl text-sm text-text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
