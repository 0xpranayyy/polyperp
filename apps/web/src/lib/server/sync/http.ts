import 'server-only';
import { rateLimited as sharedRateLimited } from '../rate-limit';
import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore } from '../rewards/http';
import { RewardsError } from '../rewards/service';

/** Sync needs a database and the session secret; Rewards itself may be off. */
export function syncServerEnabled(): boolean {
  return !!process.env.DATABASE_URL?.trim() && (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32;
}

/** 60 calls per minute per wallet, shared across instances when Redis is configured. */
export function rateLimited(address: string): Promise<boolean> {
  return sharedRateLimited(`sync:${address}`, 60);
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
