'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import Link from 'next/link';
import { Button } from '@/components/ui';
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

  // Raw messages can expose internals (URLs, stack hints); show them only in development.
  const detail = process.env.NODE_ENV === 'development' && error.message
    ? error.message
    : 'An unexpected error occurred. Collateral and positions live on Polymarket. If you were placing an order, check Open Orders and Positions before trying again.';

  return (
    <div className="relative min-h-[60vh] flex flex-col items-center justify-center px-4 py-16 text-center">
      <div aria-hidden className="absolute left-1/2 top-1/3 -z-10 h-64 w-64 -translate-x-1/2 rounded-full bg-red/[0.07] blur-3xl" />
      <BrandIcon size="md" className="mb-5 opacity-95" />
      <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-red/25 bg-red/[0.07] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-red">
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-red" />Something went wrong
      </p>
      <h1 className="text-2xl font-semibold tracking-tight mb-2">This page hit an error</h1>
      <p className="text-sm text-text-muted max-w-md mb-6">{detail}</p>
      {error.digest && (
        <p className="mb-6 rounded-full border border-white/[0.08] px-3 py-1 font-mono text-micro text-text-dim">Ref {error.digest}</p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button onClick={reset}>Try again</Button>
        <Button asChild variant="secondary"><Link href="/markets">Markets</Link></Button>
      </div>
    </div>
  );
}
