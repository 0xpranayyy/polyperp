'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { ChevronDown, Search, X } from 'lucide-react';
import { DOC_CATEGORIES, type DocMeta } from '@/lib/docs/categories';
import { DocsIcon } from './docs-icon';

function matches(doc: DocMeta, q: string) {
  if (!q) return true;
  const hay = `${doc.title} ${doc.description} ${doc.headings.map((h) => h.text).join(' ')}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

function SidebarNav({ docs, query, onNavigate }: { docs: DocMeta[]; query: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const filtered = docs.filter((d) => matches(d, query));
  if (!filtered.length) {
    return <p className="px-3 py-6 text-sm text-text-dim">No pages match “{query}”.</p>;
  }
  return (
    <nav aria-label="Documentation" className="space-y-6">
      {DOC_CATEGORIES.map((cat) => {
        const items = filtered.filter((d) => d.category === cat.id);
        if (!items.length) return null;
        return (
          <div key={cat.id}>
            <p className="flex items-center gap-2 px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-dim">
              <DocsIcon name={cat.icon} size={12} color={cat.accent} />
              {cat.title}
            </p>
            <ul className="relative space-y-0.5 border-l border-white/[0.06] ml-3">
              {items.map((d) => {
                const href = `/docs/${d.slug}`;
                const active = pathname === href;
                return (
                  <li key={d.slug}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={clsx(
                        'relative -ml-px block border-l py-1.5 pl-4 pr-2 text-sm transition-colors',
                        active ? 'border-brand text-white font-medium' : 'border-transparent text-text-muted hover:text-white hover:border-white/30',
                      )}
                    >
                      {active && <span aria-hidden className="absolute -left-px top-1/2 h-5 w-px -translate-y-1/2 bg-brand shadow-[0_0_12px_2px_rgba(201,255,51,0.55)]" />}
                      {d.title}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function SearchBox({ value, onChange, inputRef }: { value: string; onChange: (v: string) => void; inputRef?: React.Ref<HTMLInputElement> }) {
  return (
    <label className="relative block">
      <span className="sr-only">Search documentation</span>
      <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-dim" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search docs"
        className="h-9 w-full rounded-[var(--radius-control)] border border-white/[0.08] bg-white/[0.03] pl-8 pr-9 text-sm text-white placeholder:text-text-dim outline-none transition-colors focus:border-brand/40 focus:bg-white/[0.05]"
      />
      <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-md border border-white/[0.08] px-1.5 text-micro text-text-dim">/</kbd>
    </label>
  );
}

/** Desktop: sticky sidebar. Mobile: a sticky bar that opens a drawer. "/" focuses search. */
export function DocsSidebar({ docs }: { docs: DocMeta[] }) {
  const pathname = usePathname();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const desktopInput = useRef<HTMLInputElement>(null);
  const mobileInput = useRef<HTMLInputElement>(null);
  const current = useMemo(() => docs.find((d) => pathname === `/docs/${d.slug}`), [docs, pathname]);

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        if (window.matchMedia('(min-width: 1024px)').matches) desktopInput.current?.focus();
        else { setOpen(true); window.setTimeout(() => mobileInput.current?.focus(), 50); }
      }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  return (
    <>
      <aside className="hidden lg:block">
        <div className="sticky top-[calc(5rem+28px)] max-h-[calc(100vh-7rem)] overflow-y-auto pb-10 pr-2 docs-scroll">
          <Link href="/docs" className={clsx('mb-5 flex items-center gap-2 px-3 text-sm font-semibold', pathname === '/docs' ? 'text-brand' : 'text-white hover:text-brand')}>
            Documentation
          </Link>
          <div className="mb-6 px-1"><SearchBox value={query} onChange={setQuery} inputRef={desktopInput} /></div>
          <SidebarNav docs={docs} query={query} />
        </div>
      </aside>

      {/* Mobile: compact bar that names the current page and opens the navigation drawer. */}
      <div className="lg:hidden sticky top-0 z-30 -mx-4 -mt-[calc(4.5rem+16px)] mb-4 px-4 pt-[calc(4.5rem+16px)] pb-3 bg-gradient-to-b from-black from-80% to-transparent">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="docs-drawer"
          className="flex w-full items-center justify-between gap-3 rounded-[var(--radius-control)] border border-white/[0.08] bg-[#0a0a0a]/90 px-4 py-2.5 text-sm backdrop-blur-xl"
        >
          <span className="truncate"><span className="text-text-dim">Docs / </span>{current?.title ?? 'Overview'}</span>
          <ChevronDown aria-hidden="true" size={16} className="text-text-muted shrink-0" />
        </button>
      </div>

      {open && (
        <div className="lg:hidden fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Documentation navigation" id="docs-drawer">
          <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-fade-in" />
          <div className="docs-drawer absolute inset-y-0 left-0 flex w-[min(85vw,340px)] flex-col border-r border-white/[0.08] bg-[#080808] shadow-2xl">
            <div className="flex items-center justify-between px-4 pt-5 pb-3">
              <Link href="/docs" className="text-sm font-semibold">Documentation</Link>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close navigation"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] text-text-muted hover:text-white focus-ring">
                <X aria-hidden="true" size={16} />
              </button>
            </div>
            <div className="px-4 pb-4"><SearchBox value={query} onChange={setQuery} inputRef={mobileInput} /></div>
            <div className="flex-1 overflow-y-auto px-1 pb-8 docs-scroll">
              <SidebarNav docs={docs} query={query} onNavigate={() => setOpen(false)} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
