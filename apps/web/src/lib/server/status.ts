import 'server-only';
import type { Db } from './rewards/db';
import { RewardsError } from './rewards/service';
import type { HealthCheck } from './admin/health';
import {
  HISTORY_DAYS, INCIDENT_IMPACTS, INCIDENT_STATUSES, STATUS_COMPONENTS, componentState, dailyUptime, dayKey, isComponentKey,
  overallState, uptimePercent, type CheckStatus, type ComponentState, type DailyCount, type IncidentImpact, type IncidentStatus,
  type LatestCheck, type OverallState,
} from '@/lib/status';

/** Daily rows kept beyond the 90 shown, so a late timezone or backfill never trims a visible day. */
const RETAIN_DAYS = 120;

const toTime = (v: unknown) => (v instanceof Date ? v.getTime() : new Date(String(v)).getTime());

/** Store one round of checks: bump each component's daily counter and its latest state. */
export async function recordChecks(db: Db, checks: HealthCheck[], now = Date.now()): Promise<number> {
  const day = dayKey(now);
  const at = new Date(now);
  let recorded = 0;
  await db.tx(async (tx) => {
    for (const c of checks) {
      if (c.status === 'not configured' || !/^[a-z0-9_-]{1,32}$/.test(c.key)) continue;
      const s: CheckStatus = c.status;
      await tx.query(
        `insert into status_daily (day, component, ok, degraded, down) values ($1, $2, $3, $4, $5)
         on conflict (day, component) do update set ok = status_daily.ok + excluded.ok,
           degraded = status_daily.degraded + excluded.degraded, down = status_daily.down + excluded.down`,
        [day, c.key, s === 'ok' ? 1 : 0, s === 'degraded' ? 1 : 0, s === 'down' ? 1 : 0]);
      await tx.query(
        `insert into status_latest (component, status, latency_ms, detail, checked_at, since) values ($1, $2, $3, $4, $5, $5)
         on conflict (component) do update set status = excluded.status, latency_ms = excluded.latency_ms,
           detail = excluded.detail, checked_at = excluded.checked_at,
           since = case when status_latest.status = excluded.status then status_latest.since else excluded.checked_at end`,
        [c.key, s, c.latencyMs, c.detail?.slice(0, 200) ?? null, at]);
      recorded++;
    }
    await tx.query('delete from status_daily where day < $1', [dayKey(now - RETAIN_DAYS * 86_400_000)]);
  });
  return recorded;
}

export interface IncidentUpdate { status: IncidentStatus; body: string; at: number; author?: string }
export interface Incident {
  id: number; title: string; impact: IncidentImpact; components: string[]; status: IncidentStatus;
  createdAt: number; resolvedAt: number | null; updates: IncidentUpdate[]; createdBy?: string;
}

/** Open incidents plus those resolved within `recentDays`, newest first. */
export async function listIncidents(db: Db, opts: { recentDays?: number; includeAuthors?: boolean; now?: number } = {}): Promise<Incident[]> {
  const since = new Date((opts.now ?? Date.now()) - (opts.recentDays ?? 30) * 86_400_000);
  const rows = await db.query<Record<string, unknown>>(
    `select id, title, impact, components, status, created_by, created_at, resolved_at from status_incidents
     where resolved_at is null or resolved_at >= $1 order by created_at desc limit 50`, [since]);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  const updates = await db.query<Record<string, unknown>>(
    `select incident_id, status, body, author, at from status_incident_updates where incident_id = any($1::bigint[]) order by at desc, id desc`, [ids]);
  return rows.map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    impact: r.impact as IncidentImpact,
    components: (r.components as string[]) ?? [],
    status: r.status as IncidentStatus,
    createdAt: toTime(r.created_at),
    resolvedAt: r.resolved_at ? toTime(r.resolved_at) : null,
    ...(opts.includeAuthors ? { createdBy: String(r.created_by) } : {}),
    updates: updates.filter((u) => Number(u.incident_id) === Number(r.id)).map((u) => ({
      status: u.status as IncidentStatus, body: String(u.body), at: toTime(u.at), ...(opts.includeAuthors ? { author: String(u.author) } : {}),
    })),
  }));
}

function parseUpdate(body: Record<string, unknown>): { status: IncidentStatus; body: string } {
  const status = String(body.status ?? '');
  if (!INCIDENT_STATUSES.includes(status as IncidentStatus)) throw new RewardsError('invalid_status', 400);
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (text.length < 1 || text.length > 2000) throw new RewardsError('invalid_body', 400);
  return { status: status as IncidentStatus, body: text };
}

function parseNewIncident(body: Record<string, unknown>) {
  const update = parseUpdate(body);
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 3 || title.length > 140) throw new RewardsError('invalid_title', 400);
  const impact = String(body.impact ?? '');
  if (!INCIDENT_IMPACTS.includes(impact as IncidentImpact)) throw new RewardsError('invalid_impact', 400);
  const components = Array.isArray(body.components) ? [...new Set(body.components.map(String))] : [];
  if (components.length === 0 || !components.every(isComponentKey)) throw new RewardsError('invalid_components', 400);
  return { ...update, title, impact: impact as IncidentImpact, components };
}

/** Open an incident with its first update. Operators only (checked by the route). */
export async function createIncident(db: Db, author: string, input: Record<string, unknown>): Promise<number> {
  const f = parseNewIncident(input);
  return db.tx(async (tx) => {
    const [row] = await tx.query<{ id: unknown }>(
      `insert into status_incidents (title, impact, components, status, created_by, resolved_at)
       values ($1, $2, $3::text[], $4, $5, case when $4 = 'resolved' then now() else null end) returning id`,
      [f.title, f.impact, f.components, f.status, author]);
    const id = Number(row.id);
    await tx.query('insert into status_incident_updates (incident_id, status, body, author) values ($1, $2, $3, $4)', [id, f.status, f.body, author]);
    return id;
  });
}

/** Post an update; "resolved" closes the incident, anything else reopens it. */
export async function addIncidentUpdate(db: Db, author: string, id: number, input: Record<string, unknown>): Promise<void> {
  const f = parseUpdate(input);
  await db.tx(async (tx) => {
    const done = await tx.query(
      `update status_incidents set status = $2, resolved_at = case when $2 = 'resolved' then coalesce(resolved_at, now()) else null end
       where id = $1 returning id`, [id, f.status]);
    if (done.length === 0) throw new RewardsError('not_found', 404);
    await tx.query('insert into status_incident_updates (incident_id, status, body, author) values ($1, $2, $3, $4)', [id, f.status, f.body, author]);
  });
}

export interface PublicComponent {
  key: string; name: string; description: string; state: ComponentState;
  since: number | null; uptime90: number | null;
  days: { day: string; pct: number | null; down: number; total: number }[];
}
export interface PublicStatus {
  overall: OverallState; components: PublicComponent[]; incidents: Incident[];
  checkedAt: number | null; source: 'recorded' | 'live' | 'none'; historyAvailable: boolean;
}

/**
 * Everything the public page and /api/status show. `latest` comes from the
 * recorded checks; when those are missing or stale (the 5-minute job is not
 * running yet), `liveChecks` supplies the current state, which is never
 * written to history.
 */
export async function buildPublicStatus(opts: {
  db: Db | null; now?: number; ops: { tradingPaused: boolean; walletSetupPaused: boolean };
  liveChecks: () => Promise<HealthCheck[]>;
}): Promise<PublicStatus> {
  const now = opts.now ?? Date.now();
  const latest = new Map<string, LatestCheck>();
  let daily: (DailyCount & { component: string })[] = [];
  let incidents: Incident[] = [];
  if (opts.db) {
    const rows = await opts.db.query<Record<string, unknown>>('select component, status, latency_ms, checked_at, since from status_latest');
    for (const r of rows) latest.set(String(r.component), { status: r.status as CheckStatus, latencyMs: r.latency_ms == null ? null : Number(r.latency_ms), checkedAt: toTime(r.checked_at), since: toTime(r.since) });
    daily = (await opts.db.query<Record<string, unknown>>(
      'select day::text as day, component, ok, degraded, down from status_daily where day >= $1', [dayKey(now - HISTORY_DAYS * 86_400_000)],
    )).map((r) => ({ day: String(r.day).slice(0, 10), component: String(r.component), ok: Number(r.ok), degraded: Number(r.degraded), down: Number(r.down) }));
    incidents = await listIncidents(opts.db, { now });
  }

  const fresh = STATUS_COMPONENTS.every((c) => { const l = latest.get(c.key); return l && now - l.checkedAt <= 15 * 60_000; });
  let source: PublicStatus['source'] = fresh ? 'recorded' : 'none';
  if (!fresh) {
    try {
      for (const c of await opts.liveChecks()) {
        if (c.status === 'not configured') continue;
        const prev = latest.get(c.key);
        latest.set(c.key, { status: c.status, latencyMs: c.latencyMs, checkedAt: now, since: prev && prev.status === c.status ? prev.since : now });
      }
      source = 'live';
    } catch { /* keep whatever was recorded */ }
  }

  const states: Record<string, ComponentState> = {};
  const components = STATUS_COMPONENTS.map((c) => {
    const l = latest.get(c.key);
    const state = componentState(c.key, l, { now, ...opts.ops, incidents });
    states[c.key] = state;
    const rows = daily.filter((d) => d.component === c.key);
    return { key: c.key, name: c.name, description: c.description, state, since: l?.since ?? null, uptime90: uptimePercent(rows), days: dailyUptime(rows, now) };
  });
  const checkedAt = Math.max(0, ...[...latest.values()].map((l) => l.checkedAt)) || null;
  return { overall: overallState(states), components, incidents, checkedAt, source, historyAvailable: daily.length > 0 };
}

let liveCache: { at: number; checks: Promise<HealthCheck[]> } | null = null;
const LIVE_TTL_MS = 60_000;

/** Live checks for the page, shared for a minute so visitors cannot multiply them. */
function cachedLiveChecks(): Promise<HealthCheck[]> {
  const now = Date.now();
  if (!liveCache || now - liveCache.at > LIVE_TTL_MS) {
    const checks = import('./admin/health').then((m) => m.runHealthChecks());
    checks.catch(() => { liveCache = null; });
    liveCache = { at: now, checks };
  }
  return liveCache.checks;
}

/** The public status, from the database when configured and the pause switches. */
export async function loadPublicStatus(): Promise<PublicStatus> {
  const [{ readOpsFlags }, db] = await Promise.all([
    import('./ops'),
    process.env.DATABASE_URL?.trim() ? import('./rewards/postgres').then((m) => m.rewardsDb()).catch(() => null) : Promise.resolve(null),
  ]);
  const ops = await readOpsFlags();
  try {
    return await buildPublicStatus({ db, ops, liveChecks: cachedLiveChecks });
  } catch {
    // Database trouble must not take the status page down with it.
    return buildPublicStatus({ db: null, ops, liveChecks: cachedLiveChecks });
  }
}
