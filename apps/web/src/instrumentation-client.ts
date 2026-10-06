import * as Sentry from '@sentry/nextjs';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN;
const ADDRESS = /\b0x[a-fA-F0-9]{40}\b/g;
const SECRET = /\b(?:Bearer\s+)?[a-zA-Z0-9_-]{32,}\b/g;

function scrub(value: string): string {
  return value.replace(ADDRESS, '[wallet address]').replace(SECRET, '[redacted]');
}

function hasConsent(): boolean {
  try { return localStorage.getItem('perpsx:sentry-consent') === 'accepted'; } catch { return false; }
}

function startSentry(enabled: boolean) {
  if (!dsn) return;
  Sentry.init({
    dsn,
    enabled: Boolean(enabled && hasConsent()),
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.NODE_ENV,
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1,
    debug: false,
    denyUrls: [/\/api\//i],
    beforeSend(event) {
      if (event.message) event.message = scrub(event.message);
      if (event.request) {
        if (event.request.url) {
          try {
            const url = new URL(event.request.url);
            event.request.url = scrub(`${url.origin}${url.pathname}`);
          } catch { event.request.url = '[redacted URL]'; }
        }
        delete event.request.query_string;
        delete event.request.data;
        delete event.request.cookies;
        if (event.request.headers) {
          for (const key of Object.keys(event.request.headers)) {
            if (/authorization|cookie|token|key/i.test(key)) delete event.request.headers[key];
          }
        }
      }
      if (event.exception?.values) {
        for (const exception of event.exception.values) {
          if (exception.value) exception.value = scrub(exception.value);
          if (exception.stacktrace?.frames) {
            for (const frame of exception.stacktrace.frames) {
              if (frame.vars) delete frame.vars;
            }
          }
        }
      }
      if (event.breadcrumbs) {
        event.breadcrumbs = event.breadcrumbs.map((crumb) => {
          if (crumb.message) crumb.message = scrub(crumb.message);
          if (crumb.data) {
            for (const key of Object.keys(crumb.data)) {
              if (/url/i.test(key) && typeof crumb.data[key] === 'string') {
                try {
                  const url = new URL(crumb.data[key] as string, window.location.origin);
                  crumb.data[key] = scrub(`${url.origin}${url.pathname}`);
                } catch { crumb.data[key] = '[redacted URL]'; }
              } else if (typeof crumb.data[key] === 'string') {
                crumb.data[key] = scrub(crumb.data[key] as string);
              }
            }
          }
          return crumb;
        });
      }
      return event;
    },
  });
}

startSentry(hasConsent());
if (typeof window !== 'undefined') {
  window.addEventListener('perpsx:privacy-consent', (event) => {
    const accepted = (event as CustomEvent<{ accepted?: boolean }>).detail?.accepted;
    if (accepted) startSentry(true);
    else void Sentry.close(0);
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
