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
      <div className="mx-auto max-w-[1400px] px-4 sm:px-6 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-24 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10 xl:gap-14">
        <DocsSidebar docs={docs} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
