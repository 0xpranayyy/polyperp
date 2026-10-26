import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { INVITE_PAGE } from '@/lib/seo';

export const metadata: Metadata = INVITE_PAGE;

export default function InviteLayout({ children }: { children: ReactNode }) {
  return children;
}
