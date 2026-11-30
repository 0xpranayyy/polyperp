import type { Db } from './db';
import { migrateAffiliates } from '../affiliates/schema';
import { MIGRATIONS, runMigrations } from './migrations';
import { checkRewardsIntegrity, type IntegrityReport } from './integrity';

/**
 * Logical database backup that runs anywhere Node runs (no pg_dump binary).
 *
 * Each table is exported in primary-key order, in chunks, as the JSON that
 * Postgres itself produces (`json_agg`), and restored with
 * `json_populate_recordset`, so Postgres does both conversions and numerics,
 * timestamps and JSON round-trip exactly. Every chunk is stored with its
 * SHA-256; the manifest is written last, so a backup without a manifest is
 * incomplete and is never used.
 *
 * Chunks are passed to Postgres as text and cast there (`($1::text)::json`):
 * a parameter typed json makes postgres.js JSON-encode the string a second time.
 *
 * Restore runs the migrations up to the backup's schema version, loads the
 * rows (inserts only: the append-only triggers do not block them), then runs
 * any newer migrations.
 */

export interface BackupStore {
  put(key: string, body: string, contentType: string): Promise<void>;
  get(key: string): Promise<string | null>;
  /** Keys under a prefix (all of them, not paged). */
  list(prefix: string): Promise<string[]>;
}

export interface ManifestTable {
  rows: number;
  chunks: { key: string; rows: number; sha256: string }[];
}

export interface BackupManifest {
  format: 1;
  createdAt: string;
  schemaVersion: number;
  affiliateSchemaVersion?: number;
  tables: Record<string, ManifestTable>;
  integrity: { ok: boolean; issues: string[]; accounts: number; ledgerRows: number; ledgerPoints: number };
}

export const BACKUP_PREFIX = 'daily/';
const CHUNK_ROWS = 5_000;
/** Bookkeeping that the restore recreates itself. */
const SKIP_TABLES = new Set(['schema_migrations']);

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`unexpected identifier ${name}`);
  return `"${name}"`;
};

async function publicTables(db: Db): Promise<string[]> {
  const rows = await db.query<{ name: string }>(
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' order by 1`);
  return rows.map((r) => r.name).filter((t) => !SKIP_TABLES.has(t));
}

/** Primary-key columns (or every column when a table has none) for a stable export order. */
async function orderColumns(db: Db, table: string): Promise<string[]> {
  const pk = await db.query<{ col: string }>(
    `select a.attname as col from pg_index i
       join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
     where i.indrelid = ('public.' || $1)::regclass and i.indisprimary
     order by array_position(i.indkey, a.attnum)`, [table]);
  if (pk.length) return pk.map((r) => r.col);
  const all = await db.query<{ col: string }>(
    `select attname as col from pg_attribute where attrelid = ('public.' || $1)::regclass and attnum > 0 and not attisdropped order by attnum`, [table]);
  return all.map((r) => r.col);
}

/** Tables ordered so every foreign-key target is loaded before the rows that point at it. */
async function loadOrder(db: Db, tables: string[]): Promise<string[]> {
  const edges = await db.query<{ child: string; parent: string }>(
    `select cl.relname as child, pl.relname as parent from pg_constraint k
       join pg_class cl on cl.oid = k.conrelid join pg_class pl on pl.oid = k.confrelid
       join pg_namespace n on n.oid = cl.relnamespace
     where k.contype = 'f' and n.nspname = 'public' and k.conrelid <> k.confrelid`);
  const parents = new Map<string, Set<string>>(tables.map((t) => [t, new Set()]));
  for (const e of edges) if (parents.has(e.child) && parents.has(e.parent)) parents.get(e.child)!.add(e.parent);
  const done: string[] = [];
  const visiting = new Set<string>();
  const visit = (t: string) => {
    if (done.includes(t)) return;
    if (visiting.has(t)) throw new Error(`foreign-key cycle at ${t}`);
    visiting.add(t);
    for (const p of [...parents.get(t)!].sort()) visit(p);
    visiting.delete(t);
    done.push(t);
  };
  for (const t of [...tables].sort()) visit(t);
  return done;
}

const stampOf = (iso: string) => iso.replace(/[:.]/g, '-').replace(/-\d{3}Z$/, 'Z');

export interface BackupResult { manifestKey: string; manifest: BackupManifest }

/** Export the database into the store under daily/<timestamp>/. Read-only on the database. */
export async function createBackup(db: Db, store: BackupStore, now = Date.now(), chunkRows = CHUNK_ROWS): Promise<BackupResult> {
  if (!Number.isInteger(chunkRows) || chunkRows < 1) throw new Error("chunkRows must be a positive integer");
  const createdAt = new Date(now).toISOString();
  const base = `${BACKUP_PREFIX}${stampOf(createdAt)}/`;
  return db.tx(async (tx) => {
    // One consistent snapshot for every table.
    await tx.exec('set transaction isolation level repeatable read, read only');
    const [v] = await tx.query<{ v: number }>('select coalesce(max(version), 0)::int as v from schema_migrations');
    const tables: Record<string, ManifestTable> = {};
    for (const table of await publicTables(tx)) {
      const order = (await orderColumns(tx, table)).map(ident).join(', ');
      const entry: ManifestTable = { rows: 0, chunks: [] };
      for (let offset = 0; ; offset += chunkRows) {
        const [r] = await tx.query<{ json: string | null; n: number }>(
          `select json_agg(t)::text as json, count(*)::int as n
           from (select * from public.${ident(table)} order by ${order} limit ${chunkRows} offset ${offset}) t`);
        if (!r.n) break;
        const key = `${base}${table}.${String(entry.chunks.length).padStart(4, '0')}.json`;
        const body = r.json ?? '[]';
        await store.put(key, body, 'application/json');
        entry.chunks.push({ key, rows: r.n, sha256: await sha256Hex(body) });
        entry.rows += r.n;
        if (r.n < chunkRows) break;
      }
      tables[table] = entry;
    }
    const affiliateVersion = tables.affiliate_schema
      ? (await tx.query<{v:number}>('select max(version)::int as v from affiliate_schema'))[0]?.v
      : undefined;
    if (tables.affiliate_schema && affiliateVersion !== 1) throw new Error('unsupported affiliate backup schema');
    const report: IntegrityReport = await checkRewardsIntegrity(tx, now);
    const manifest: BackupManifest = {
      format: 1,
      createdAt,
      schemaVersion: v.v,
      ...(affiliateVersion ? { affiliateSchemaVersion: affiliateVersion } : {}),
      tables,
      integrity: { ok: report.ok, issues: report.issues.map((i) => `${i.check}: ${i.count}`), accounts: report.accounts, ledgerRows: report.ledgerRows, ledgerPoints: report.ledgerPoints },
    };
    const manifestKey = `${base}manifest.json`;
    await store.put(manifestKey, JSON.stringify(manifest, null, 2), 'application/json');
    return { manifestKey, manifest };
  });
}

/** Re-read every object of a backup and compare checksums. Throws on any difference. */
export async function verifyStoredBackup(store: BackupStore, manifestKey: string): Promise<BackupManifest> {
  const raw = await store.get(manifestKey);
  if (!raw) throw new Error(`missing ${manifestKey}`);
  const manifest = JSON.parse(raw) as BackupManifest;
  if (manifest.format !== 1) throw new Error(`unknown backup format ${String(manifest.format)}`);
  for (const [table, t] of Object.entries(manifest.tables)) {
    for (const c of t.chunks) {
      const body = await store.get(c.key);
      if (body == null) throw new Error(`missing chunk ${c.key}`);
      if ((await sha256Hex(body)) !== c.sha256) throw new Error(`checksum mismatch in ${c.key} (${table})`);
    }
  }
  return manifest;
}

/** The newest complete backup (one with a manifest), or null. */
export async function latestManifestKey(store: BackupStore): Promise<string | null> {
  const keys = (await store.list(BACKUP_PREFIX)).filter((k) => k.endsWith('/manifest.json')).sort();
  return keys.at(-1) ?? null;
}

export interface RestoreResult { manifest: BackupManifest; rows: Record<string, number>; integrity: IntegrityReport }

/**
 * Restore a backup into an EMPTY database (no rewards accounts). Checks every
 * checksum first, loads in foreign-key order, resets id sequences, then
 * compares row counts with the manifest and runs the integrity check.
 */
export async function restoreBackup(db: Db, store: BackupStore, manifestKey: string): Promise<RestoreResult> {
  const manifest = await verifyStoredBackup(store, manifestKey);
  const latest = Math.max(...MIGRATIONS.map((m) => m.version));
  if (manifest.schemaVersion > latest) throw new Error(`backup schema ${manifest.schemaVersion} is newer than this code (${latest})`);

  await runMigrations(db, MIGRATIONS.filter((m) => m.version <= manifest.schemaVersion));
  // Some relations (such as builder analytics) were added outside the app's
  // migration stream and can therefore exist in backups stamped with an older
  // schema version. Apply only the additive migrations that provide those
  // backed-up relations before loading their rows; all other newer migrations
  // still run after the snapshot is loaded below.
  const restorePrerequisites = MIGRATIONS.filter((m) => m.version > manifest.schemaVersion
    && m.restorePrerequisiteTables?.some((table) => Object.hasOwn(manifest.tables, table)));
  if (restorePrerequisites.length) await runMigrations(db, restorePrerequisites);
  const [existing] = await db.query<{ n: number }>('select count(*)::int as n from rewards_accounts');
  if (existing.n > 0) throw new Error('target database is not empty; restore only into a new, empty database');

  if (manifest.tables.affiliate_schema) {
    if (manifest.affiliateSchemaVersion !== 1 || manifest.schemaVersion < 14) throw new Error('unsupported affiliate restore schema');
    const existingAffiliateTables = (await publicTables(db)).filter(t => t.startsWith('affiliate_') && t !== 'affiliate_schema');
    for (const table of existingAffiliateTables) {
      const rows = await db.query(`select 1 from public.${ident(table)} limit 1`);
      if (rows.length) throw new Error('target affiliate database is not empty; restore only into a new, empty database');
    }
    await migrateAffiliates(db);
  }

  await db.tx(async (tx) => {
    const tables = Object.keys(manifest.tables);
    const present = new Set(await publicTables(tx));
    for (const t of tables) if (!present.has(t)) throw new Error(`table ${t} from the backup does not exist in the target`);
    const order = await loadOrder(tx, tables);
    // Migrations may seed rows (e.g. default campaigns); the backup's rows replace them.
    // The target holds no accounts, so these are seeds only. Append-only tables
    // refuse this delete if they somehow hold rows, which stops the restore.
    for (const table of [...order].reverse()) await tx.query(`delete from public.${ident(table)}`);
    for (const table of order) {
      for (const c of manifest.tables[table].chunks) {
        const body = (await store.get(c.key))!;
        if (table === 'rewards_accounts') {
          // Referrals point at other accounts in the same table: load without them, then link.
          await tx.query(
            `insert into public.rewards_accounts select * from json_populate_recordset(null::public.rewards_accounts,
               (select coalesce(json_agg((e::jsonb - 'referred_by')::json), '[]'::json) from json_array_elements(($1::text)::json) e))`, [body]);
        } else {
          await tx.query(`insert into public.${ident(table)} select * from json_populate_recordset(null::public.${ident(table)}, ($1::text)::json)`, [body]);
        }
      }
      if (table === 'rewards_accounts') {
        for (const c of manifest.tables[table].chunks) {
          await tx.query(
            `update public.rewards_accounts a set referred_by = x.referred_by
             from json_populate_recordset(null::public.rewards_accounts, ($1::text)::json) x
             where a.address = x.address and x.referred_by is not null`, [(await store.get(c.key))!]);
        }
      }
    }
    // Continue id sequences after the restored rows.
    const serials = await tx.query<{ t: string; c: string }>(
      `select c.relname as t, a.attname as c from pg_class c join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid
       where n.nspname = 'public' and c.relkind = 'r' and pg_get_serial_sequence('public.' || c.relname, a.attname) is not null`);
    for (const s of serials) {
      await tx.query(
        `select setval(pg_get_serial_sequence('public.${s.t}', '${s.c}'), coalesce((select max(${ident(s.c)}) from public.${ident(s.t)}), 0) + 1, false)`);
    }
  });

  await runMigrations(db);
  const rows: Record<string, number> = {};
  for (const [table, t] of Object.entries(manifest.tables)) {
    const [r] = await db.query<{ n: number }>(`select count(*)::int as n from public.${ident(table)}`);
    rows[table] = r.n;
    if (r.n !== t.rows) throw new Error(`${table}: restored ${r.n} rows, backup has ${t.rows}`);
  }
  return { manifest, rows, integrity: await checkRewardsIntegrity(db) };
}
