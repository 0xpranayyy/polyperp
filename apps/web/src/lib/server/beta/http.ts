import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { BETA_SESSION_COOKIE, readBetaSession } from './auth';
import { betaAccess, BetaError } from './service';
import { rewardsDb } from '../rewards/postgres';

export const betaNoStore = { 'Cache-Control': 'no-store' };
export type BetaRequestAuth = { ok: true; userId: string; recoveryOnly: boolean } | { ok: false; response: NextResponse };

export async function requireBetaApi(req: NextRequest, options: { recovery?: boolean } = {}): Promise<BetaRequestAuth> {
  const userId = await readBetaSession(req.cookies.get(BETA_SESSION_COOKIE)?.value);
  if (!userId) return { ok: false, response: NextResponse.json({ error: 'authentication_required' }, { status: 401, headers: betaNoStore }) };
  try {
    const access = await betaAccess(await rewardsDb(), userId);
    if (!access.entitled && !(options.recovery && access.recoveryOnly)) {
      return { ok: false, response: NextResponse.json({ error: access.revoked ? 'access_revoked' : 'beta_access_required', recoveryOnly: access.recoveryOnly }, { status: 403, headers: betaNoStore }) };
    }
    return { ok: true, userId, recoveryOnly: access.recoveryOnly };
  } catch (error) {
    const status = error instanceof BetaError ? error.status : 503;
    const code = error instanceof BetaError ? error.code : 'beta_unavailable';
    return { ok: false, response: NextResponse.json({ error: code }, { status, headers: betaNoStore }) };
  }
}

export function betaErrorResponse(error: unknown): NextResponse {
  if (error instanceof BetaError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
  console.error('[beta]', error instanceof Error ? error.message : error);
  return NextResponse.json({ error: 'beta_unavailable' }, { status: 503, headers: betaNoStore });
}
