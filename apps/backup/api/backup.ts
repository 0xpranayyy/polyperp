import { connectPostgres } from '../../web/src/lib/server/rewards/postgres-client';
import { createBackup, verifyStoredBackup } from '../../web/src/lib/server/rewards/backup';
import { r2FromEnv } from '../lib/r2';
import { alert, authorized, safeMessage, writeStatus } from '../lib/run';

/**
 * Daily backup (Vercel Cron). Exports the production database with the
 * read-only role into R2, then reads every object back and checks it.
 */
export async function GET(req: Request): Promise<Response> {
  if (!authorized(req)) return new Response('unauthorized', { status: 401 });
  const started = Date.now();
  try {
    const url = process.env.DATABASE_URL?.trim();
    if (!url) throw new Error('DATABASE_URL is not configured');
    const store = r2FromEnv();
    const { db, end } = connectPostgres(url);
    try {
      const { manifestKey, manifest } = await createBackup(db, store);
      await verifyStoredBackup(store, manifestKey);
      const rows = Object.fromEntries(Object.entries(manifest.tables).map(([t, v]) => [t, v.rows]));
      if (!manifest.integrity.ok) {
        await alert('Backup saved, but the rewards data has integrity issues', `${manifestKey}\n\n${manifest.integrity.issues.join('\n')}`);
      }
      console.log(`[backup] ok ${manifestKey} in ${Date.now() - started} ms`, JSON.stringify(rows));
      await writeStatus(store, 'backup', { ok: true, at: new Date().toISOString(), manifestKey, rows, integrity: manifest.integrity, ms: Date.now() - started });
      return Response.json({ ok: true, manifestKey, rows, integrity: manifest.integrity, ms: Date.now() - started });
    } finally {
      await end();
    }
  } catch (e) {
    const message = safeMessage(e);
    console.error(`[backup] FAILED ${message}`);
    await writeStatus(null, 'backup', { ok: false, at: new Date().toISOString(), error: message });
    await alert('Daily backup FAILED', `${message}\n\nNo backup was saved today. Neon point-in-time restore (7 days) still covers the database.`);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
