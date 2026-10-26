import { NextResponse, type NextRequest } from 'next/server';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { gateAdmin } from '@/lib/server/admin/auth';
import { addNote, correctPoints, restrictWallet, unrestrictWallet, userProfile, normalizeWallet } from '@/lib/server/admin/users';
import { audit } from '@/lib/server/admin/controls';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ address: string }> };
const fail = (e: unknown) => {
  if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
  throw e;
};

/** Operator-only wallet drill-down. Opening a profile is itself audited. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    const db = await rewardsDb();
    const address = normalizeWallet((await ctx.params).address);
    await audit(db, gate.address, 'user_profile_view', { target: address });
    return NextResponse.json(await userProfile(db, address), { headers: noStore });
  } catch (e) { return fail(e); }
}

/**
 * Team actions on a wallet. `note` is open to every team member; `restrict`,
 * `unrestrict` and `correct_points` need an operator wallet and a reason.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const body = await readJson(req).catch(() => ({} as Record<string, unknown>));
  const operatorOnly = body.action !== 'note';
  const gate = await gateAdmin(req, operatorOnly ? 'operator' : 'viewer');
  if (!gate.ok) return gate.response;
  const address = (await ctx.params).address;
  try {
    const db = await rewardsDb();
    switch (body.action) {
      case 'note': await addNote(db, gate.address, address, body.body); break;
      case 'restrict': await restrictWallet(db, gate.address, address, body.reason); break;
      case 'unrestrict': if (!(await unrestrictWallet(db, gate.address, address, body.reason))) throw new RewardsError('not_restricted', 409); break;
      case 'correct_points': if (!(await correctPoints(db, gate.address, address, body.points, body.reason))) throw new RewardsError('already_applied', 409); break;
      default: throw new RewardsError('unknown_action', 400);
    }
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) { return fail(e); }
}
