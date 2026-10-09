import type { Metadata } from 'next';
import { DocsSidebar } from '@/components/docs/docs-sidebar';
import { getDocsMeta } from '@/lib/docs/load';

export const metadata: Metadata = {
  title: { default: 'Documentation', template: '%s · PerpsX Docs' },
  description: 'Guides and reference for trading perpetual futures on PerpsX.',
};

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const docs = getDocsMeta();
  return (
    <div className="relative">
      {/* Soft brand glow behind the docs; purely decorative. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-24 -z-10 h-[32rem] bg-[radial-gradient(ellipse_60%_50%_at_30%_0%,rgba(201,255,51,0.07),transparent_70%),radial-gradient(ellipse_40%_40%_at_85%_10%,rgba(124,108,255,0.07),transparent_70%)]" />
      <div className="mx-auto max-w-[1400px] px-4 sm:px-6 pt-4 pb-24 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10 xl:gap-14">
        <DocsSidebar docs={docs} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
