import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PRIVATE_PAGE } from '@/lib/seo';
import { BetaPageGate } from '@/lib/server/beta/page-gate';

// Rewards contains account-specific points and referrals and is behind the beta gate.
export const metadata: Metadata = { ...PRIVATE_PAGE, title: 'Rewards' };

export default function Layout({ children }: { children: ReactNode }) {
  return <BetaPageGate allowRecovery>{children}</BetaPageGate>;
}
