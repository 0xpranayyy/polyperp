'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { BrandIcon } from '@/components/brand/logo';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center px-4 text-center">
      <BrandIcon size="md" className="mb-5 opacity-95" />
      <p className="text-[10px] uppercase tracking-[0.2em] text-text-dim mb-3">Something went wrong</p>
      <h1 className="text-2xl font-semibold mb-2">PerpsX hit an error</h1>
      <p className="text-sm text-text-muted max-w-md mb-6">
        {error.message || 'An unexpected error occurred. You can try again or return to markets.'}
      </p>
      {error.digest && (
        <p className="text-[10px] text-text-dim font-mono mb-6">Ref {error.digest}</p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button onClick={reset}>Try again</Button>
        <Link href="/markets">
          <Button variant="secondary">Markets</Button>
        </Link>
      </div>
    </div>
  );
}
