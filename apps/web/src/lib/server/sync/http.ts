import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore } from '../rewards/http';
import { RewardsError } from '../rewards/service';

/** Sync needs a database and the session secret; Rewards itself may be off. */
export function syncServerEnabled(): boolean {
  return !!process.env.DATABASE_URL?.trim() && (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32;
}

const hits = new Map<string, number[]>();
/** At most `limit` calls per minute per key, in this server instance. */
export function rateLimited(key: string, limit = 60, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > limit;
}

export function syncRoute(handler: (req: NextRequest) => Promise<NextResponse>) {
  return async (req: NextRequest) => {
    if (!syncServerEnabled()) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') assertSameOrigin(req);
      return await handler(req);
    } catch (err) {
      if (err instanceof RewardsError) return NextResponse.json({ error: err.code }, { status: err.status, headers: noStore });
      console.error('[sync]', err instanceof Error ? err.message : err);
      return NextResponse.json({ error: 'internal' }, { status: 500, headers: noStore });
    }
  };
}
