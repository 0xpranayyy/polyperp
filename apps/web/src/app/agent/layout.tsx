import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PRIVATE_PAGE } from '@/lib/seo';
import { BetaPageGate } from '@/lib/server/beta/page-gate';

// Minting a delegated trading key is account-specific and must never be
// indexed or shared; it sits behind the same gate as the other private pages.
export const metadata: Metadata = { ...PRIVATE_PAGE, title: 'Connect an agent' };

export default function Layout({ children }: { children: ReactNode }) {
  return <BetaPageGate>{children}</BetaPageGate>;
}
