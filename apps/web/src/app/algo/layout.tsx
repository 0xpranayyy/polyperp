import type { ReactNode } from 'react';
import { BetaPageGate } from '@/lib/server/beta/page-gate';
import { PRIVATE_PAGE } from '@/lib/seo';

export const metadata = { ...PRIVATE_PAGE, title: 'Automated trading' };

export default function Layout({ children }: { children: ReactNode }) {
  return <BetaPageGate>{children}</BetaPageGate>;
}
