'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { ArrowUp } from 'lucide-react';
import type { DocMeta } from '@/lib/docs/categories';

/** "On this page" outline with scroll-spy: highlights the section currently in view. */
export function DocsToc({ headings }: { headings: DocMeta['headings'] }) {
  const [active, setActive] = useState<string | null>(headings[0]?.id ?? null);

  useEffect(() => {
    const els = headings.map((h) => document.getElementById(h.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-96px 0px -65% 0px', threshold: [0, 1] },
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [headings]);

  if (headings.length < 2) return null;
  return (
    <nav aria-label="On this page" className="text-sm">
      <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-dim">On this page</p>
      <ul className="space-y-1 border-l border-white/[0.06]">
        {headings.map((h) => (
          <li key={h.id}>
            <a
              href={`#${h.id}`}
              aria-current={active === h.id ? 'location' : undefined}
              className={clsx(
                '-ml-px block border-l py-1 text-[13px] leading-snug transition-colors',
                h.depth === 3 ? 'pl-6' : 'pl-3',
                active === h.id ? 'border-brand text-white' : 'border-transparent text-text-dim hover:text-white',
              )}
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
        className="mt-6 inline-flex items-center gap-1.5 text-xs text-text-dim hover:text-white transition-colors"
      >
        <ArrowUp aria-hidden="true" size={12} />Back to top
      </button>
    </nav>
  );
}

/** Reading progress hairline + click-to-copy for code blocks rendered from Markdown. */
export function DocsEnhancer() {
  useEffect(() => {
    const bar = document.getElementById('docs-progress');
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (bar) bar.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    };
    const onClick = async (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]');
      if (!btn) return;
      const code = btn.closest('.docs-code')?.querySelector('code')?.textContent ?? '';
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = 'Copied';
        window.setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
      } catch { /* clipboard blocked */ }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('click', onClick);
    };
  }, []);
  return (
    <div aria-hidden className="fixed inset-x-0 top-0 z-[70] h-0.5">
      <div id="docs-progress" className="h-full origin-left bg-gradient-to-r from-brand/40 via-brand to-brand shadow-[0_0_10px_rgba(201,255,51,0.6)]" style={{ transform: 'scaleX(0)' }} />
    </div>
  );
}
