import { r2FromEnv } from '../lib/r2';
import { authorized, safeMessage } from '../lib/run';

/**
 * Last backup and drill results for the team dashboard. Read-only; needs
 * `Authorization: Bearer $STATUS_TOKEN` (separate from CRON_SECRET, so the
 * dashboard can read status but never trigger a job).
 */
export async function GET(req: Request): Promise<Response> {
  if (!authorized(req, process.env.STATUS_TOKEN?.trim())) return new Response('unauthorized', { status: 401 });
  try {
    const store = r2FromEnv();
    const [backup, drill] = await Promise.all([store.get('status/backup.json'), store.get('status/drill.json')]);
    return Response.json({ backup: backup ? JSON.parse(backup) : null, drill: drill ? JSON.parse(drill) : null }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: safeMessage(e) }, { status: 500 });
  }
}
