'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';

export function Reveal({
  children,
  className,
  delay = 0,
  instant = false,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  /** Skip scroll fade-in — use for above-the-fold hero content */
  instant?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(instant);
  const lockedRef = useRef(instant);

  useEffect(() => {
    if (instant || lockedRef.current) return;
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          lockedRef.current = true;
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [instant]);

  return (
    <div
      ref={ref}
      className={clsx(
        instant ? '' : 'transition-[opacity,transform,filter] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]',
        visible ? 'opacity-100 translate-y-0 blur-0' : instant ? '' : 'opacity-0 translate-y-8 blur-[6px]',
        className,
      )}
      style={instant ? undefined : { transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}
