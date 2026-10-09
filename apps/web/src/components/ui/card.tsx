import clsx from 'clsx';

/**
 * Surface for grouped content. A faint lit top edge and a slight vertical
 * gradient give depth without adding visual weight; `interactive` adds a
 * hover lift for cards that act as links.
 */
export function Card({ children, className, padding = true, interactive = false }: {
  children: React.ReactNode;
  className?: string;
  padding?: boolean;
  interactive?: boolean;
}) {
  return (
    <div className={clsx(
      'surface-card border border-border rounded-[var(--radius-panel)]',
      padding && 'p-4',
      interactive && 'surface-card--interactive',
      className,
    )}>
      {children}
    </div>
  );
}
