import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PRIVATE_PAGE } from '@/lib/seo';

export const metadata: Metadata = { ...PRIVATE_PAGE, title: 'Settings' };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
