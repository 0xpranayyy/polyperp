#!/usr/bin/env tsx
/**
 * Apply the rewards schema to DATABASE_URL. Idempotent; the API also applies
 * it lazily on first use, so this is for provisioning and CI checks.
 *
 *   DATABASE_URL=postgres://... npm run rewards:migrate
 */
import postgres from 'postgres';
import { REWARDS_SCHEMA } from '../apps/web/src/lib/server/rewards/schema';

const url = process.env.DATABASE_URL?.trim();
if (!url || url.startsWith('pglite:')) {
  console.error('Set DATABASE_URL to a Postgres connection string (e.g. a Neon dev branch).');
  process.exit(1);
}

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const sql = postgres(url, { max: 1, prepare: false, ssl: local ? false : 'require' });
try {
  await sql.unsafe(REWARDS_SCHEMA);
  const tables = await sql`select table_name from information_schema.tables where table_name like 'rewards_%' order by 1`;
  console.log(`✓ rewards schema applied (${tables.map((t) => t.table_name).join(', ')})`);
} finally {
  await sql.end();
}
