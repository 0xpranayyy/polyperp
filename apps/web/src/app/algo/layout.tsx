import type { ReactNode } from 'react';
import { BetaPageGate } from '@/lib/server/beta/page-gate';

export default function Layout({ children }: { children: ReactNode }) {
  return <BetaPageGate>{children}</BetaPageGate>;
}
