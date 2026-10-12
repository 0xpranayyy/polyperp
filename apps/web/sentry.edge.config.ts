import * as Sentry from '@sentry/nextjs';
import { scrubBreadcrumb, scrubServerEvent } from './src/lib/sentry-scrub';

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;

/**
 * Server errors only, scrubbed of personal data and secrets before sending
 * (see src/lib/sentry-scrub.ts and the privacy policy). No performance
 * traces: their URLs and spans could carry wallet addresses.
 */
Sentry.init({
  dsn: dsn || undefined,
  enabled: !!dsn && process.env.VERCEL_ENV === 'production',
  environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
  sendDefaultPii: false,
  tracesSampleRate: 0,
  maxBreadcrumbs: 30,
  beforeSend: (event) => scrubServerEvent(event),
  beforeBreadcrumb: (b) => scrubBreadcrumb(b),
  debug: false,
});
