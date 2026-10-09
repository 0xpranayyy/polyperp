'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { BrandIcon } from '@/components/brand/logo';

export default function GlobalError({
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
    <html lang="en" className="dark">
      <body className="bg-black text-white min-h-screen flex flex-col items-center justify-center px-4 text-center">
        <BrandIcon size="lg" className="mb-6" />
        <p className="text-xs uppercase tracking-widest text-neutral-500 mb-3">Critical error</p>
        <h1 className="text-2xl font-semibold mb-2">PerpsX failed to load</h1>
        <p className="text-sm text-neutral-400 max-w-md mb-8">
          {process.env.NODE_ENV === 'development' && error.message ? error.message : 'A fatal error occurred. Please reload the page.'}
        </p>
        <button
          type="button"
          onClick={reset}
          className="px-6 py-2.5 rounded-full bg-brand text-black text-sm font-medium hover:opacity-90 transition-opacity"
        >
          Reload
        </button>
      </body>
    </html>
  );
}
