'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface SelectItem {
  id: string;
  label: string;
  /** Secondary text, e.g. token name or a shortened address. */
  sub?: string;
  /** Extra text matched by search but not shown. */
  keywords?: string;
  /** Shown instead of selecting, e.g. why a chain is unavailable. */
  disabledReason?: string;
}

/**
 * Searchable single-select. Keyboard: type to filter, ↑/↓ to move, Enter to
 * pick, Escape to close. Disabled items stay visible with their reason.
 */
export function SearchSelect({
  label,
  items,
  value,
  onChange,
  placeholder = 'Select',
  searchPlaceholder = 'Search',
  disabled,
}: {
  label: string;
  items: SelectItem[];
  value: string | null;
  onChange: (id: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const selected = items.find((i) => i.id === value) ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => `${i.label} ${i.sub ?? ''} ${i.keywords ?? ''}`.toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, filtered.findIndex((i) => i.id === value)));
    const onDoc = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => document.removeEventListener('mousedown', onDoc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (item: SelectItem | undefined) => {
    if (!item || item.disabledReason) return;
    onChange(item.id);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <p className="mb-1.5 text-xs text-text-muted">{label}</p>
      <button
        type="button"
        disabled={disabled}
        aria-label={label + (selected ? `: ${selected.label}` : '')}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-3.5 text-left text-sm transition-colors hover:border-white/[0.16] disabled:opacity-50 focus-ring md:h-10"
      >
        <span className="min-w-0 truncate">
          {selected ? <>{selected.label}{selected.sub && <span className="ml-1.5 text-text-dim">{selected.sub}</span>}</> : <span className="text-text-dim">{placeholder}</span>}
        </span>
        <ChevronDown aria-hidden="true" size={15} className={clsx('shrink-0 text-text-dim transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute top-full z-50 mt-1.5 overflow-hidden rounded-[var(--radius-control)] border border-white/[0.1] bg-[#121212] shadow-[0_20px_50px_-15px_rgba(0,0,0,0.9)] w-[min(18rem,calc(100vw-3rem))] left-0 [.relative:last-child_&]:left-auto [.relative:last-child_&]:right-0">
          <div className="flex items-center gap-2 border-b border-white/[0.07] px-3">
            <Search aria-hidden="true" size={14} className="shrink-0 text-text-dim" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              placeholder={searchPlaceholder}
              aria-label={`Search ${label.toLowerCase()}`}
              aria-controls={listId}
              aria-activedescendant={filtered[active] ? `${listId}-${active}` : undefined}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(filtered.length - 1, a + 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
                else if (e.key === 'Enter') { e.preventDefault(); pick(filtered[active]); }
                else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); }
              }}
              className="h-10 w-full bg-transparent text-base outline-none placeholder:text-text-dim md:text-sm"
            />
          </div>
          <ul id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 && <li className="px-3 py-3 text-sm text-text-dim">No matches</li>}
            {filtered.map((item, i) => (
              <li
                key={item.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={item.id === value}
                aria-disabled={!!item.disabledReason}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(item)}
                className={clsx('flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm',
                  i === active && 'bg-white/[0.06]', item.disabledReason && 'cursor-not-allowed opacity-50')}
              >
                <span className="min-w-0">
                  <span className="block truncate">{item.label}{item.sub && <span className="ml-1.5 text-text-dim">{item.sub}</span>}</span>
                  {item.disabledReason && <span className="block text-xs text-text-dim">{item.disabledReason}</span>}
                </span>
                {item.id === value && <Check aria-hidden="true" size={14} className="shrink-0 text-white" />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
