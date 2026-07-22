'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

/** Mainnet uses wallet-only auth — signup redirects to login. */
export default function SignupPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/auth/login');
  }, [router]);

  return (
    <div className="min-h-screen dot-grid flex items-center justify-center p-4">
      <p className="text-sm text-text-muted">
        Redirecting to{' '}
        <Link href="/auth/login" className="text-white underline">
          wallet sign-in
        </Link>
        …
      </p>
    </div>
  );
}
