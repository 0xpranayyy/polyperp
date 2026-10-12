import type { Db } from './db';
import { MIGRATIONS } from './migrations';

/**
 * Proves the rewards data agrees with itself. The ledger is the source of
 * truth; every total and leaderboard number must be its sum, and every
 * point-earning fill must have its ledger row (and the other way round).
 */
export interface IntegrityIssue {
  check: string;
  count: number;
  /** Up to five examples, for investigation. */
  sample: Record<string, unknown>[];
}

export interface IntegrityReport {
  ok: boolean;
  checkedAt: string;
  schemaVersion: number;
  latestVersion: number;
  accounts: number;
  ledgerRows: number;
  ledgerPoints: number;
  erasures: number;
  issues: IntegrityIssue[];
}

const CHECKS: { check: string; sql: string }[] = [
  {
    check: 'lifetime total differs from the ledger',
    sql: `select a.address, a.lifetime_points as stored, coalesce(l.points, 0) as ledger
          from rewards_accounts a
          left join (select address, sum(points) as points from rewards_ledger group by address) l using (address)
          where a.lifetime_points <> round(coalesce(l.points, 0), 2)`,
  },
  {
    check: 'season total differs from the ledger',
    sql: `select coalesce(t.season, l.season) as season, coalesce(t.address, l.address) as address,
                 t.points as stored, l.points as ledger
          from rewards_season_totals t
          full join (select season, address, sum(points) as points from rewards_ledger group by season, address) l
            on l.season = t.season and l.address = t.address
          where coalesce(t.points, 0) <> round(coalesce(l.points, 0), 2)`,
  },
  {
    check: 'fill earned points with no matching ledger row',
    sql: `select f.trade_id, f.side, f.address, f.points
          from rewards_fills f
          left join rewards_ledger l on l.ref_id = 'vol:' || f.trade_id || ':' || f.side
          where f.points > 0 and (l.id is null or l.points <> f.points or l.address <> f.address)`,
  },
  {
    check: 'volume ledger row with no matching fill',
    sql: `select l.ref_id, l.address, l.points
          from rewards_ledger l
          left join rewards_fills f on l.ref_id = 'vol:' || f.trade_id || ':' || f.side
          where l.kind = 'volume' and f.trade_id is null`,
  },
  {
    check: 'negative or zero ledger amount outside an adjustment',
    sql: `select id, address, kind, points from rewards_ledger where points <= 0 and kind <> 'adjustment'`,
  },
];

export async function checkRewardsIntegrity(db: Db, now = Date.now()): Promise<IntegrityReport> {
  const issues: IntegrityIssue[] = [];
  for (const { check, sql } of CHECKS) {
    const rows = await db.query<Record<string, unknown>>(sql);
    if (rows.length) issues.push({ check, count: rows.length, sample: rows.slice(0, 5) });
  }
  const [stats] = await db.query<{ accounts: number; ledger_rows: number; ledger_points: number; erasures: number; version: number }>(
    `select (select count(*)::int from rewards_accounts) as accounts,
            (select count(*)::int from rewards_ledger) as ledger_rows,
            (select coalesce(sum(points), 0) from rewards_ledger) as ledger_points,
            (select count(*)::int from rewards_erasures) as erasures,
            (select coalesce(max(version), 0)::int from schema_migrations) as version`);
  const latestVersion = Math.max(...MIGRATIONS.map((m) => m.version));
  if (stats.version !== latestVersion) {
    issues.push({ check: 'database schema is not at the latest migration', count: 1, sample: [{ database: stats.version, code: latestVersion }] });
  }
  return {
    ok: issues.length === 0,
    checkedAt: new Date(now).toISOString(),
    schemaVersion: stats.version,
    latestVersion,
    accounts: stats.accounts,
    ledgerRows: stats.ledger_rows,
    ledgerPoints: Number(stats.ledger_points),
    erasures: stats.erasures,
    issues,
  };
}
