import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore, sessionAddress } from '../rewards/http';
import { RewardsError } from '../rewards/service';
import { emailFeatureEnabled } from './notify';
import { APP_URL } from '@/lib/brand';

/**
 * Origin for links in emails. Production always uses the canonical site so a
 * forged Host header cannot put another domain's links in our emails; local
 * and preview builds use the site the request came to.
 */
export function originOf(req: NextRequest): string {
  return process.env.VERCEL_ENV === 'production' ? APP_URL : req.nextUrl.origin;
}

export type EmailGate = { ok: true; address: string } | { ok: false; response: NextResponse };

export async function gateEmail(req: NextRequest, needSession = true): Promise<EmailGate | { ok: true; address: null }> {
  if (!emailFeatureEnabled()) return { ok: false, response: NextResponse.json({ error: 'not_available' }, { status: 404, headers: noStore }) };
  if (req.method !== 'GET') {
    try { assertSameOrigin(req); } catch (e) {
      if (e instanceof RewardsError) return { ok: false, response: NextResponse.json({ error: e.code }, { status: e.status, headers: noStore }) };
      throw e;
    }
  }
  const address = await sessionAddress(req);
  if (!address && needSession) return { ok: false, response: NextResponse.json({ error: 'sign_in_required' }, { status: 401, headers: noStore }) };
  if (address && req.method !== 'GET' && req.method !== 'DELETE') {
    const { rewardsDb } = await import('../rewards/postgres');
    const { isRestricted } = await import('../admin/users');
    if (await isRestricted(await rewardsDb(), address)) return { ok: false, response: NextResponse.json({ error: 'wallet_restricted' }, { status: 403, headers: noStore }) };
  }
  return { ok: true, address: address as string };
}
