import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { BetaPageGate } from '@/lib/server/beta/page-gate';
import { PRIVATE_PAGE } from '@/lib/seo';

export const metadata: Metadata = { ...PRIVATE_PAGE, title: 'Trading terminal' };

export default function Layout({ children }: { children: ReactNode }) {
  return <BetaPageGate allowPublicBrowse>{children}</BetaPageGate>;
}
