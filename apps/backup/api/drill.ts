import { PGlite } from '@electric-sql/pglite';
import { wrapPglite } from '../../web/src/lib/server/rewards/pglite';
import { latestManifestKey, restoreBackup } from '../../web/src/lib/server/rewards/backup';
import { r2FromEnv } from '../lib/r2';
import { alert, authorized, safeMessage, writeStatus } from '../lib/run';

const MAX_AGE_H = 30;

/**
 * Daily restore drill (Vercel Cron, after the backup). Restores the newest
 * backup into an empty in-memory Postgres and checks checksums, row counts and
 * rewards integrity. Also the alarm for a backup that silently did not run:
 * it fails when the newest backup is older than 30 hours. Never touches the
 * production database.
 */
export async function GET(req: Request): Promise<Response> {
  if (!authorized(req)) return new Response('unauthorized', { status: 401 });
  const started = Date.now();
  try {
    const store = r2FromEnv();
    const key = await latestManifestKey(store);
    if (!key) throw new Error('there are no backups in the bucket');
    const pg = new PGlite();
    try {
      const { manifest, rows, integrity } = await restoreBackup(wrapPglite(pg), store, key);
      const ageH = (Date.now() - Date.parse(manifest.createdAt)) / 3_600_000;
      if (ageH > MAX_AGE_H) throw new Error(`the newest backup (${key}) is ${ageH.toFixed(1)} hours old`);
      if (!integrity.ok) throw new Error(`restored data has integrity issues: ${integrity.issues.map((i) => `${i.check}: ${i.count}`).join('; ')}`);
      console.log(`[drill] ok ${key} in ${Date.now() - started} ms`, JSON.stringify(rows));
      await writeStatus(store, 'drill', { ok: true, at: new Date().toISOString(), manifestKey: key, ageHours: Number(ageH.toFixed(1)), rows, ms: Date.now() - started });
      return Response.json({ ok: true, manifestKey: key, ageHours: Number(ageH.toFixed(1)), rows, ms: Date.now() - started });
    } finally {
      await pg.close();
    }
  } catch (e) {
    const message = safeMessage(e);
    console.error(`[drill] FAILED ${message}`);
    await writeStatus(null, 'drill', { ok: false, at: new Date().toISOString(), error: message });
    await alert('Restore drill FAILED', `${message}\n\nThe newest backup could not be proven restorable. Check the backup job and the bucket today.`);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
