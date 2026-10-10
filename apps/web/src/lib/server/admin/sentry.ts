import 'server-only';

/**
 * Error monitoring for the team dashboard, read from Sentry's API.
 *
 * Needs a token that can read issues and stats: SENTRY_READ_TOKEN (a
 * personal token with org:read, project:read, event:read). The build's
 * SENTRY_AUTH_TOKEN is usually an organization token, which Sentry limits to
 * source-map uploads, so it is only used here when it is a personal token.
 */
export interface SentryIssue { title: string; culprit: string | null; count: number; users: number; lastSeen: string; level: string; link: string }
export interface SentrySummary {
  status: 'ok' | 'no_token' | 'forbidden' | 'error';
  message?: string;
  errors24h: number | null;
  errorsLastHour: number | null;
  hourly: { at: string; count: number }[];
  spike: boolean;
  issues: SentryIssue[];
}

const PLACEHOLDER = /^aapka-|^your-|^<|^$/;
const CACHE_MS = 60_000;
let cache: { at: number; value: SentrySummary } | null = null;

function config() {
  const read = process.env.SENTRY_READ_TOKEN?.trim();
  const auth = process.env.SENTRY_AUTH_TOKEN?.trim();
  const token = read || (auth?.startsWith('sntryu_') ? auth : undefined);
  const org = process.env.SENTRY_ORG?.trim() ?? '';
  const project = process.env.SENTRY_PROJECT?.trim() ?? '';
  return {
    token,
    org: PLACEHOLDER.test(org) ? null : org,
    project: PLACEHOLDER.test(project) ? null : project,
    base: (process.env.SENTRY_URL?.trim() || 'https://sentry.io').replace(/\/$/, ''),
  };
}

export function sentryConfigured(): boolean {
  const c = config();
  return !!c.token && !!c.org;
}

/** Accepted errors per hour from stats_v2, plus the 24h total and a spike flag. */
export function parseStats(body: unknown): Pick<SentrySummary, 'errors24h' | 'errorsLastHour' | 'hourly' | 'spike'> {
  const b = body as { intervals?: string[]; groups?: { by?: { outcome?: string }; series?: Record<string, number[]> }[] };
  const group = b.groups?.find((g) => g.by?.outcome === 'accepted');
  const series = group?.series?.['sum(quantity)'] ?? [];
  const hourly = (b.intervals ?? []).map((at, i) => ({ at, count: series[i] ?? 0 }));
  const total = hourly.reduce((s, h) => s + h.count, 0);
  const last = hourly.at(-1)?.count ?? 0;
  const earlier = hourly.slice(0, -1);
  const avg = earlier.length ? earlier.reduce((s, h) => s + h.count, 0) / earlier.length : 0;
  // A spike: the latest hour is at least 10 errors and three times the earlier average.
  return { errors24h: total, errorsLastHour: last, hourly, spike: last >= 10 && last >= avg * 3 };
}

export function parseIssues(body: unknown): SentryIssue[] {
  if (!Array.isArray(body)) return [];
  return body.slice(0, 10).map((i: Record<string, unknown>) => ({
    title: String(i.title ?? 'Unknown error').slice(0, 200),
    culprit: typeof i.culprit === 'string' ? i.culprit.slice(0, 200) : null,
    count: Number(i.count ?? 0),
    users: Number(i.userCount ?? 0),
    lastSeen: String(i.lastSeen ?? ''),
    level: String(i.level ?? 'error'),
    link: String(i.permalink ?? ''),
  }));
}

const empty = (status: SentrySummary['status'], message?: string): SentrySummary =>
  ({ status, message, errors24h: null, errorsLastHour: null, hourly: [], spike: false, issues: [] });

export async function sentrySummary(now = Date.now()): Promise<SentrySummary> {
  const c = config();
  if (!c.token) return empty('no_token', 'Add SENTRY_READ_TOKEN: a personal token with org:read, project:read and event:read.');
  if (!c.org) return empty('no_token', 'Set SENTRY_ORG to your Sentry organization slug.');
  if (cache && now - cache.at < CACHE_MS) return cache.value;

  const get = (path: string) => fetch(`${c.base}/api/0/${path}`, {
    headers: { Authorization: `Bearer ${c.token}` }, cache: 'no-store', signal: AbortSignal.timeout(8_000),
  });
  try {
    const query = encodeURIComponent(`is:unresolved${c.project ? ` project:${c.project}` : ''}`);
    const [statsRes, issuesRes] = await Promise.all([
      get(`organizations/${c.org}/stats_v2/?field=sum(quantity)&category=error&interval=1h&statsPeriod=24h&groupBy=outcome`),
      get(`organizations/${c.org}/issues/?query=${query}&statsPeriod=24h&sort=freq&limit=10`),
    ]);
    if (statsRes.status === 401 || statsRes.status === 403) {
      return empty('forbidden', 'The Sentry token cannot read this organization. Use a personal token with org:read, project:read and event:read.');
    }
    if (!statsRes.ok) {
      const detail = await statsRes.json().then((b: { detail?: string }) => b.detail).catch(() => undefined);
      if (/no projects/i.test(detail ?? '')) return empty('no_token', 'The Sentry organization has no project yet. Create a Next.js project in Sentry, then set SENTRY_PROJECT.');
      return empty('error', `Sentry stats returned ${statsRes.status}${detail ? `: ${detail}` : ''}`);
    }
    const value: SentrySummary = {
      status: 'ok',
      ...parseStats(await statsRes.json()),
      issues: issuesRes.ok ? parseIssues(await issuesRes.json()) : [],
    };
    cache = { at: now, value };
    return value;
  } catch (e) {
    return empty('error', e instanceof Error ? e.message : 'Sentry did not answer');
  }
}
