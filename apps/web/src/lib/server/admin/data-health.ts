import 'server-only';
import type { Db } from '../rewards/db';
import { checkRewardsIntegrity, type IntegrityReport } from '../rewards/integrity';

/**
 * Data safety at a glance: the last backup and restore drill (from the
 * perpsx-backup project), live rewards integrity, and database size.
 */
export interface JobStatus { ok: boolean; at: string; error?: string; manifestKey?: string; ageHours?: number; rows?: Record<string, number>; ms?: number }
export interface DataHealth {
  backups: { configured: boolean; backup: JobStatus | null; drill: JobStatus | null; error: string | null };
  integrity: IntegrityReport | null;
  database: { sizeBytes: number; tables: { name: string; rows: number }[] } | null;
}

export async function backupStatus(): Promise<DataHealth['backups']> {
  const url = process.env.BACKUP_STATUS_URL?.trim();
  const token = process.env.BACKUP_STATUS_TOKEN?.trim();
  if (!url || !token) return { configured: false, backup: null, drill: null, error: null };
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/api/status`, {
      headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { configured: true, backup: null, drill: null, error: `status endpoint answered ${res.status}` };
    const body = (await res.json()) as { backup: JobStatus | null; drill: JobStatus | null };
    return { configured: true, backup: body.backup, drill: body.drill, error: null };
  } catch (e) {
    return { configured: true, backup: null, drill: null, error: e instanceof Error ? e.message.slice(0, 160) : 'unreachable' };
  }
}

export async function databaseStats(db: Db): Promise<NonNullable<DataHealth['database']>> {
  const [size] = await db.query<{ b: unknown }>('select pg_database_size(current_database()) as b');
  const names = await db.query<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1");
  const tables = await Promise.all(names.map(async ({ t }) => {
    if (!/^[a-z_][a-z0-9_]*$/.test(t)) return { name: t, rows: 0 };
    const [r] = await db.query<{ n: unknown }>(`select count(*) as n from public."${t}"`);
    return { name: t, rows: Number(r.n) };
  }));
  return { sizeBytes: Number(size.b), tables };
}

export async function dataHealth(db: Db | null): Promise<DataHealth> {
  const [backups, integrity, database] = await Promise.all([
    backupStatus(),
    db ? checkRewardsIntegrity(db).catch(() => null) : Promise.resolve(null),
    db ? databaseStats(db).catch(() => null) : Promise.resolve(null),
  ]);
  return { backups, integrity, database };
}
