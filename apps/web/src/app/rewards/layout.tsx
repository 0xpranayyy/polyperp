import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PRIVATE_PAGE, pageMetadata, rewardsPublic } from '@/lib/seo';

// Indexed only while the program is open to the public.
export const metadata: Metadata = rewardsPublic()
  ? pageMetadata({ title: 'Rewards', description: 'Earn points for trading perpetual futures on PerpsX, climb the weekly leaderboard and invite friends with your referral link.', path: '/rewards' })
  : { ...PRIVATE_PAGE, title: 'Rewards' };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
