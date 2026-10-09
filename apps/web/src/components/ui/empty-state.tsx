import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** Calm placeholder for "nothing here yet", with an optional icon and next action. */
export function EmptyState({ title, description, action, icon: Icon }: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return <div className="px-4 py-10 text-center">
    {Icon && (
      <span className="relative mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.03] text-text-muted">
        <span aria-hidden className="absolute inset-0 rounded-full bg-brand/10 blur-md" />
        <Icon aria-hidden="true" size={18} className="relative" />
      </span>
    )}
    <p className="text-sm font-medium text-white">{title}</p>
    {description && <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-text-muted">{description}</p>}
    {action && <div className="mt-5 flex justify-center">{action}</div>}
  </div>;
}
