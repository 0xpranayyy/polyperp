import clsx from 'clsx';

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex gap-1 p-1 bg-surface-2 rounded-full border border-border" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={clsx(
            'px-4 py-1.5 rounded-full text-sm font-medium transition-all focus-ring',
            active === tab.id
              ? 'bg-white text-black'
              : 'text-text-muted hover:text-white',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
export function PanelTabs({
  tabs,
  active,
  onChange,
  className,
}: {
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={clsx('flex border-b border-border shrink-0 overflow-x-auto', className)}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={clsx(
            'flex-1 min-w-[4.5rem] py-2.5 px-2 text-xs font-medium transition-colors whitespace-nowrap focus-ring',
            active === tab.id ? 'text-white border-b-2 border-brand' : 'text-text-muted hover:text-white',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
