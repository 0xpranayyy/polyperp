'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { DEFAULT_TRADE_HREF } from '@/lib/config';

export default function SignupPage() {
  const router = useRouter();
  useEffect(() => { router.replace(DEFAULT_TRADE_HREF); }, [router]);
  return null;
}
