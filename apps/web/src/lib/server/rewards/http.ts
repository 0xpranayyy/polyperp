import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, readSession, rewardsServerEnabled } from './auth';
import { RewardsError } from './service';

export const noStore = { 'Cache-Control': 'no-store' };

/**
 * Wrap a rewards route: 404 when the program is off, JSON errors for known
 * failures, and a same-origin check on every state-changing request.
 */
export function rewardsRoute(handler: (req: NextRequest) => Promise<NextResponse>) {
  return async (req: NextRequest) => {
    if (!rewardsServerEnabled()) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') assertSameOrigin(req);
      return await handler(req);
    } catch (err) {
      if (err instanceof RewardsError) {
        return NextResponse.json({ error: err.code }, { status: err.status, headers: noStore });
      }
      console.error('[rewards]', err instanceof Error ? err.message : err);
      return NextResponse.json({ error: 'internal' }, { status: 500, headers: noStore });
    }
  };
}

export function assertSameOrigin(req: NextRequest): void {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (!origin || !host) throw new RewardsError('forbidden_origin', 403);
  try {
    if (new URL(origin).host !== host) throw new Error('mismatch');
  } catch {
    throw new RewardsError('forbidden_origin', 403);
  }
}

export async function sessionAddress(req: NextRequest): Promise<string | null> {
  return readSession(req.cookies.get(SESSION_COOKIE)?.value);
}

/**
 * The signed-in wallet, or 401. A wallet the team has restricted gets 403:
 * every feature that uses this (Rewards, sync writes) is closed to it.
 * Data download and deletion use `sessionAddress` and stay available.
 */
export async function requireSession(req: NextRequest): Promise<string> {
  const address = await sessionAddress(req);
  if (!address) throw new RewardsError('unauthenticated', 401);
  if (process.env.DATABASE_URL?.trim()) {
    const { rewardsDb } = await import('./postgres');
    const { assertNotRestricted } = await import('../admin/users');
    await assertNotRestricted(await rewardsDb(), address);
  }
  return address;
}

export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 256_000) throw new RewardsError('body_too_large', 413);
  try {
    const body = text ? JSON.parse(text) : {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    return body;
  } catch {
    throw new RewardsError('invalid_json', 400);
  }
}
