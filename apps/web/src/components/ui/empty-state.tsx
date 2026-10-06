import type { ReactNode } from 'react';

export function EmptyState({ title, description, action }: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return <div className="px-4 py-8 text-center">
    <p className="text-sm font-medium text-white">{title}</p>
    {description && <p className="mt-1 text-xs text-text-muted">{description}</p>}
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>;
}
