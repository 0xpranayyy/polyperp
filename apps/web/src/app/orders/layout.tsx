import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PRIVATE_PAGE } from '@/lib/seo';
import { BetaPageGate } from '@/lib/server/beta/page-gate';

export const metadata: Metadata = { ...PRIVATE_PAGE, title: 'Open orders' };

export default function Layout({ children }: { children: ReactNode }) {
  return <BetaPageGate allowRecovery>{children}</BetaPageGate>;
}
