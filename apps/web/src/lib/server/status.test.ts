import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from './rewards/db';
import type { HealthCheck } from './admin/health';

vi.mock('server-only', () => ({}));
const { addIncidentUpdate, buildPublicStatus, createIncident, listIncidents, recordChecks } = await import('./status');

const NOW = Date.UTC(2026, 9, 14, 12);
const OP = '0x' + 'f'.repeat(40);
const ops = { tradingPaused: false, walletSetupPaused: false };
const check = (key: string, status: HealthCheck['status']): HealthCheck => ({ key, label: key, status, latencyMs: 50, detail: null });
const all = (status: HealthCheck['status']) => ['perps', 'relayer', 'rpc', 'db', 'redis'].map((k) => check(k, status));

let db: Db;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
beforeEach(async () => { await resetTestDb(db); });

describe('recordChecks', () => {
  it('counts per day, keeps "since" while the state holds and moves it on a change', async () => {
    await recordChecks(db, [...all('ok'), check('edge', 'not configured')], NOW);
    await recordChecks(db, all('ok'), NOW + 300_000);
    await recordChecks(db, [check('perps', 'down')], NOW + 600_000);
    const daily = await db.query<{ component: string; ok: number; down: number }>("select component, ok, down from status_daily where day = '2026-10-14' order by component");
    expect(daily.find((r) => r.component === 'perps')).toMatchObject({ ok: 2, down: 1 });
    expect(daily.some((r) => r.component === 'edge')).toBe(false); // not configured is not recorded
    const [rpc] = await db.query<{ since: Date }>("select since from status_latest where component = 'rpc'");
    expect(new Date(rpc.since).getTime()).toBe(NOW);
    const [perps] = await db.query<{ status: string; since: Date }>("select status, since from status_latest where component = 'perps'");
    expect(perps.status).toBe('down');
    expect(new Date(perps.since).getTime()).toBe(NOW + 600_000);
  });

  it('drops daily rows older than the retention window', async () => {
    await recordChecks(db, all('ok'), NOW - 130 * 86_400_000);
    await recordChecks(db, all('ok'), NOW);
    const [{ n }] = await db.query<{ n: number }>("select count(distinct day)::int as n from status_daily");
    expect(n).toBe(1);
  });
});

describe('incidents', () => {
  it('validates input', async () => {
    const ok = { title: 'Orders failing', impact: 'major', status: 'investigating', components: ['perps'], body: 'Looking into it.' };
    await expect(createIncident(db, OP, { ...ok, title: 'x' })).rejects.toMatchObject({ code: 'invalid_title' });
    await expect(createIncident(db, OP, { ...ok, components: ['nope'] })).rejects.toMatchObject({ code: 'invalid_components' });
    await expect(createIncident(db, OP, { ...ok, impact: 'huge' })).rejects.toMatchObject({ code: 'invalid_impact' });
    await expect(createIncident(db, OP, { ...ok, body: '' })).rejects.toMatchObject({ code: 'invalid_body' });
    await expect(addIncidentUpdate(db, OP, 999, { status: 'resolved', body: 'x' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('opens, updates and resolves with a timeline', async () => {
    const id = await createIncident(db, OP, { title: 'Orders failing', impact: 'major', status: 'investigating', components: ['perps', 'perps'], body: 'Looking into it.' });
    await addIncidentUpdate(db, OP, id, { status: 'monitoring', body: 'Fix deployed.' });
    let [inc] = await listIncidents(db);
    expect(inc).toMatchObject({ id, status: 'monitoring', components: ['perps'], resolvedAt: null });
    expect(inc.updates.map((u) => u.status)).toEqual(['monitoring', 'investigating']);
    expect(inc).not.toHaveProperty('createdBy'); // public listing has no authors
    await addIncidentUpdate(db, OP, id, { status: 'resolved', body: 'All good.' });
    [inc] = await listIncidents(db, { includeAuthors: true });
    expect(inc.status).toBe('resolved');
    expect(inc.resolvedAt).not.toBeNull();
    expect(inc.createdBy).toBe(OP);
  });
});

describe('buildPublicStatus', () => {
  it('uses recorded checks when fresh, without a live check', async () => {
    await recordChecks(db, all('ok'), NOW - 60_000);
    const live = vi.fn(async () => all('down'));
    const s = await buildPublicStatus({ db, now: NOW, ops, liveChecks: live });
    expect(live).not.toHaveBeenCalled();
    expect(s).toMatchObject({ overall: 'operational', source: 'recorded', historyAvailable: true });
    expect(s.components.map((c) => c.key)).toEqual(['perps', 'relayer', 'rpc', 'db']); // internal checks stay internal
    expect(s.components[0].uptime90).toBe(100);
  });

  it('falls back to a live check when records are stale, without writing history', async () => {
    await recordChecks(db, all('ok'), NOW - 3_600_000);
    const s = await buildPublicStatus({ db, now: NOW, ops, liveChecks: async () => [check('perps', 'down'), check('relayer', 'ok'), check('rpc', 'ok'), check('db', 'ok')] });
    expect(s).toMatchObject({ overall: 'major_outage', source: 'live' });
    const [{ down }] = await db.query<{ down: number }>("select coalesce(sum(down), 0)::int as down from status_daily");
    expect(down).toBe(0);
  });

  it('reflects pause switches and open incidents; works without a database', async () => {
    await recordChecks(db, all('ok'), NOW - 60_000);
    await createIncident(db, OP, { title: 'Database maintenance', impact: 'maintenance', status: 'identified', components: ['db'], body: 'Planned.' });
    const s = await buildPublicStatus({ db, now: NOW, ops: { tradingPaused: true, walletSetupPaused: false }, liveChecks: async () => [] });
    expect(s.components.find((c) => c.key === 'perps')?.state).toBe('paused');
    expect(s.components.find((c) => c.key === 'db')?.state).toBe('maintenance');
    expect(s.overall).toBe('partial_outage');
    const noDb = await buildPublicStatus({ db: null, now: NOW, ops, liveChecks: async () => all('ok') });
    expect(noDb).toMatchObject({ overall: 'operational', source: 'live', historyAvailable: false, incidents: [] });
  });
});
