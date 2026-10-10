import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore, sessionAddress } from '../rewards/http';
import { RewardsError } from '../rewards/service';
import { emailFeatureEnabled } from './notify';

/** Origin for links in emails: the site the request came to, so local and preview links work. */
export function originOf(req: NextRequest): string {
  return req.nextUrl.origin;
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
  return { ok: true, address: address as string };
}
