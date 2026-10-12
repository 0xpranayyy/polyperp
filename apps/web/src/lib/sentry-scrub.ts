import type { Breadcrumb, ErrorEvent } from '@sentry/nextjs';

/**
 * Removes personal data and secrets from a server-side Sentry event before it
 * leaves our servers: no request bodies, cookies, headers, query strings, IPs
 * or user records, and wallet addresses, emails, connection strings and long
 * tokens are masked in every message and stack value. Server errors are sent
 * under legitimate interests (see the privacy policy), so nothing that
 * identifies a person may remain.
 */
const ADDRESS = /\b0x[a-fA-F0-9]{40}\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@[^\s]+/gi;
const SECRET = /\b(?:Bearer\s+)?[A-Za-z0-9_\-+/=]{32,}\b/g;

export function scrubText(value: string): string {
  return value
    .replace(URL_CREDENTIALS, '[credential url]')
    .replace(ADDRESS, '[wallet address]')
    .replace(EMAIL, '[email]')
    .replace(SECRET, '[redacted]');
}

function scrubUrl(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  try {
    const u = new URL(raw, 'https://placeholder.invalid');
    return scrubText(u.origin === 'https://placeholder.invalid' ? u.pathname : `${u.origin}${u.pathname}`);
  } catch {
    return '[redacted url]';
  }
}

export function scrubServerEvent(event: ErrorEvent): ErrorEvent {
  delete event.user;
  delete event.server_name;
  if (event.message) event.message = scrubText(event.message);
  if (event.transaction) event.transaction = scrubText(event.transaction);
  if (event.request) {
    event.request = { method: event.request.method, url: scrubUrl(event.request.url) };
  }
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = scrubText(ex.value);
    for (const frame of ex.stacktrace?.frames ?? []) {
      delete frame.vars;
      if (frame.context_line) frame.context_line = scrubText(frame.context_line);
      frame.pre_context = frame.pre_context?.map(scrubText);
      frame.post_context = frame.post_context?.map(scrubText);
    }
  }
  if (event.extra) event.extra = Object.fromEntries(Object.entries(event.extra).map(([k, v]) => [k, typeof v === 'string' ? scrubText(v) : '[removed]']));
  if (event.tags) event.tags = Object.fromEntries(Object.entries(event.tags).map(([k, v]) => [k, typeof v === 'string' ? scrubText(v) : v]));
  event.breadcrumbs = event.breadcrumbs?.map(scrubBreadcrumb).filter((b): b is Breadcrumb => b !== null);
  return event;
}

export function scrubBreadcrumb(b: Breadcrumb): Breadcrumb | null {
  const out: Breadcrumb = { ...b };
  if (out.message) out.message = scrubText(out.message);
  if (out.data) {
    const url = typeof out.data.url === 'string' ? scrubUrl(out.data.url) : undefined;
    out.data = { ...(url ? { url } : {}), ...(out.data.method ? { method: out.data.method } : {}), ...(out.data.status_code ? { status_code: out.data.status_code } : {}) };
  }
  return out;
}
