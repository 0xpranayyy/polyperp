import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseIssues, parseStats, sentrySummary } from './sentry';

const stats = (series: number[]) => ({
  intervals: series.map((_, i) => `2026-10-10T${String(i).padStart(2, '0')}:00:00Z`),
  groups: [{ by: { outcome: 'accepted' }, series: { 'sum(quantity)': series } }, { by: { outcome: 'filtered' }, series: { 'sum(quantity)': series.map(() => 99) } }],
});

describe('Sentry summary', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('totals accepted errors and flags a spike in the latest hour', () => {
    expect(parseStats(stats([1, 2, 1, 2]))).toMatchObject({ errors24h: 6, errorsLastHour: 2, spike: false });
    expect(parseStats(stats([2, 2, 2, 30])).spike).toBe(true);
    expect(parseStats({})).toMatchObject({ errors24h: 0, hourly: [] });
  });

  it('keeps the top issues with links', () => {
    expect(parseIssues([{ title: 'TypeError: x', culprit: 'trade-panel', count: '12', userCount: 3, lastSeen: 't', level: 'error', permalink: 'https://s/1' }]))
      .toEqual([{ title: 'TypeError: x', culprit: 'trade-panel', count: 12, users: 3, lastSeen: 't', level: 'error', link: 'https://s/1' }]);
    expect(parseIssues(null)).toEqual([]);
  });

  it('asks for a read token instead of using an organization token', async () => {
    vi.stubEnv('SENTRY_READ_TOKEN', '');
    vi.stubEnv('SENTRY_AUTH_TOKEN', 'sntrys_abc');
    vi.stubEnv('SENTRY_ORG', 'perpsx');
    expect((await sentrySummary()).status).toBe('no_token');
  });

  it('reports a token without access as forbidden', async () => {
    vi.stubEnv('SENTRY_READ_TOKEN', 'sntryu_x');
    vi.stubEnv('SENTRY_ORG', 'perpsx');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403 })));
    expect((await sentrySummary(1)).status).toBe('forbidden');
  });
});
