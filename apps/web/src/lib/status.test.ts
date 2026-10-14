import { describe, expect, it } from 'vitest';
import { componentState, dailyUptime, formatUptime, overallState, uptimePercent, STALE_MS } from './status';

const NOW = Date.UTC(2026, 9, 14, 12);
const fresh = (status: 'ok' | 'degraded' | 'down') => ({ status, checkedAt: NOW - 60_000, since: NOW - 3_600_000, latencyMs: 100 });

describe('componentState', () => {
  it('maps the latest check, and treats stale or missing data as unknown', () => {
    expect(componentState('perps', fresh('ok'), { now: NOW })).toBe('operational');
    expect(componentState('perps', fresh('degraded'), { now: NOW })).toBe('degraded');
    expect(componentState('perps', fresh('down'), { now: NOW })).toBe('outage');
    expect(componentState('perps', undefined, { now: NOW })).toBe('unknown');
    expect(componentState('perps', { ...fresh('ok'), checkedAt: NOW - STALE_MS - 1 }, { now: NOW })).toBe('unknown');
  });

  it('shows a deliberate pause on the paused component only', () => {
    expect(componentState('perps', fresh('ok'), { now: NOW, tradingPaused: true })).toBe('paused');
    expect(componentState('relayer', fresh('ok'), { now: NOW, walletSetupPaused: true })).toBe('paused');
    expect(componentState('rpc', fresh('ok'), { now: NOW, tradingPaused: true })).toBe('operational');
    expect(componentState('perps', fresh('down'), { now: NOW, tradingPaused: true })).toBe('outage'); // worst wins
  });

  it('applies open incidents to their components; resolved and scheduled do not count', () => {
    const inc = (impact: 'minor' | 'major' | 'maintenance', status: 'investigating' | 'resolved' | 'scheduled' = 'investigating') => [{ impact, status, components: ['perps'] }];
    expect(componentState('perps', fresh('ok'), { now: NOW, incidents: inc('major') })).toBe('outage');
    expect(componentState('perps', fresh('ok'), { now: NOW, incidents: inc('minor') })).toBe('degraded');
    expect(componentState('perps', fresh('ok'), { now: NOW, incidents: inc('maintenance') })).toBe('maintenance');
    expect(componentState('perps', fresh('ok'), { now: NOW, incidents: inc('major', 'resolved') })).toBe('operational');
    expect(componentState('perps', fresh('ok'), { now: NOW, incidents: inc('major', 'scheduled') })).toBe('operational');
    expect(componentState('db', fresh('ok'), { now: NOW, incidents: inc('major') })).toBe('operational');
  });
});

describe('overallState', () => {
  it('ranks trading outages highest', () => {
    expect(overallState({ perps: 'outage', db: 'operational' })).toBe('major_outage');
    expect(overallState({ perps: 'operational', db: 'outage' })).toBe('partial_outage');
    expect(overallState({ perps: 'paused', db: 'operational' })).toBe('partial_outage');
    expect(overallState({ perps: 'maintenance', db: 'operational' })).toBe('maintenance');
    expect(overallState({ perps: 'degraded', db: 'operational' })).toBe('degraded');
    expect(overallState({ perps: 'operational', db: 'unknown' })).toBe('operational');
    expect(overallState({ perps: 'unknown', db: 'unknown' })).toBe('unknown');
  });
});

describe('uptime', () => {
  it('builds one bar per day with no-data days as null, never 100%', () => {
    const days = dailyUptime([{ day: '2026-10-14', ok: 280, degraded: 6, down: 2 }, { day: '2026-10-12', ok: 288, degraded: 0, down: 0 }], NOW, 4);
    expect(days.map((d) => d.day)).toEqual(['2026-10-11', '2026-10-12', '2026-10-13', '2026-10-14']);
    expect(days[0].pct).toBeNull();
    expect(days[1].pct).toBe(100);
    expect(days[2].pct).toBeNull();
    expect(days[3].pct).toBeCloseTo((286 / 288) * 100, 6); // slow counts as up
  });

  it('computes and formats overall uptime without rounding a failure up to 100%', () => {
    expect(uptimePercent([])).toBeNull();
    expect(uptimePercent([{ day: 'd', ok: 9, degraded: 0, down: 1 }])).toBe(90);
    expect(formatUptime(null)).toBe('No data');
    expect(formatUptime(100)).toBe('100%');
    expect(formatUptime(99.999)).toBe('100%');
    expect(formatUptime(99.987)).toBe('99.98%');
  });
});
