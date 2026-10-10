import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore, sessionAddress } from '../rewards/http';
import { RewardsError } from '../rewards/service';
import { rateLimited } from '../rate-limit';
import { adminAddresses, roleOf, type AdminRole } from './summary';

export type AdminGate = { ok: true; address: string; role: AdminRole } | { ok: false; response: NextResponse };

const deny = (error: string, status: number): AdminGate => ({ ok: false, response: NextResponse.json({ error }, { status, headers: noStore }) });

/** Wallet sign-in plus the allow-list; `need: 'operator'` for controls. */
export async function gateAdmin(req: NextRequest, need: AdminRole = 'viewer'): Promise<AdminGate> {
  if (adminAddresses().size === 0) return deny('not_found', 404);
  if (req.method !== 'GET') {
    try { assertSameOrigin(req); } catch (e) { if (e instanceof RewardsError) return deny(e.code, e.status); throw e; }
  }
  const address = (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32 ? await sessionAddress(req) : null;
  if (!address) return deny('sign_in_required', 401);
  const role = roleOf(address);
  if (!role || (need === 'operator' && role !== 'operator')) return deny('forbidden', 403);
  if (await rateLimited(`admin:${address}`, 60)) return deny('rate_limited', 429);
  return { ok: true, address, role };
}
