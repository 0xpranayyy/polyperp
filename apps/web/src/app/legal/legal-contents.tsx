export function LegalContents({ items }: { items: { id: string; label: string }[] }) {
  return <nav aria-label="On this page" className="mb-8 rounded-[var(--radius-control)] border border-border bg-surface-2/50 p-4">
    <p className="text-xs font-medium text-white mb-2">On this page</p>
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-text-muted">{items.map((item) => <li key={item.id}><a className="underline-offset-4 hover:text-white hover:underline" href={`#${item.id}`}>{item.label}</a></li>)}</ul>
  </nav>;
}
