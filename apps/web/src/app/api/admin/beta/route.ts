import { NextResponse, type NextRequest } from 'next/server';
import { BetaError, createAdminInvite, currentBetaMode, disableAdminInvite, grantUserAccess, listBetaInvites, listBetaUsers, revokeUserAccess, setLaunchMode, setReferralAllowance } from '@/lib/server/beta/service';
import { betaNoStore } from '@/lib/server/beta/http';
import { gateBetaAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { assertSameOrigin } from '@/lib/server/rewards/http';
import { RewardsError } from '@/lib/server/rewards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await gateBetaAdmin(req);
  if (!gate.ok) return gate.response;
  try {
    const db = await rewardsDb();
    const [users, invites] = await Promise.all([listBetaUsers(db), listBetaInvites(db)]);
    const [mode, modeRows] = await Promise.all([
      currentBetaMode(db),
      db.query<{ updated_at: string; updated_by: string | null }>(
        'select updated_at, updated_by from beta_launch_mode where singleton = true'),
    ]);
    if (!modeRows[0]) throw new BetaError('beta_unavailable', 503);
    return NextResponse.json({ users, invites, mode, modeUpdatedAt: modeRows[0].updated_at, modeUpdatedBy: modeRows[0].updated_by, role: gate.role }, { headers: betaNoStore });
  } catch (error) {
    return NextResponse.json({ error: error instanceof BetaError ? error.code : 'beta_unavailable' }, { status: error instanceof BetaError ? error.status : 503, headers: betaNoStore });
  }
}

export async function POST(req: NextRequest) {
  const gate = await gateBetaAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try { assertSameOrigin(req); } catch (error) {
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
    throw error;
  }
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'invalid_json' }, { status: 400, headers: betaNoStore }); }
  const action = typeof body.action === 'string' ? body.action : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
  if (reason.length < 5) return NextResponse.json({ error: 'reason_required' }, { status: 400, headers: betaNoStore });
  const db = await rewardsDb();
  try {
    const result = await db.tx(async (tx) => {
      let output: Record<string, unknown> = { ok: true };
      let detail: Record<string, unknown> = { reason };
      switch (action) {
        case 'create_invite': {
          const invite = await createAdminInvite(tx, gate.address, {
            maxRedemptions: Number(body.maxRedemptions),
            expiresAt: typeof body.expiresAt === 'string' && body.expiresAt ? body.expiresAt : null,
            customCode: typeof body.customCode === 'string' ? body.customCode : null,
          });
          output = { ...output, invite };
          detail = { ...detail, maxRedemptions: invite.maxRedemptions, expiresAt: invite.expiresAt, customCode: typeof body.customCode === 'string' && body.customCode.trim().length > 0 };
          break;
        }
        case 'disable_invite': {
          const id = Number(body.id);
          if (!Number.isSafeInteger(id) || id < 1) throw new BetaError('invite_not_found', 404);
          await disableAdminInvite(tx, id);
          detail = { ...detail, inviteId: id };
          break;
        }
        case 'grant_access': {
          const userId = typeof body.userId === 'string' ? body.userId : '';
          await grantUserAccess(tx, gate.address, userId);
          detail = { ...detail, userId };
          break;
        }
        case 'revoke_access': {
          const userId = typeof body.userId === 'string' ? body.userId : '';
          await revokeUserAccess(tx, gate.address, userId, reason);
          detail = { ...detail, userId };
          break;
        }
        case 'set_allowance': {
          const userId = typeof body.userId === 'string' ? body.userId : '';
          const allowance = Number(body.allowance);
          const value = await setReferralAllowance(tx, gate.address, userId, allowance);
          output = { ...output, allowance: value };
          detail = { ...detail, userId, allowance: value.allowance, used: value.used };
          break;
        }
        case 'set_mode': {
          if (body.mode !== 'INVITE_ONLY' && body.mode !== 'PUBLIC') throw new BetaError('invalid_launch_mode', 400);
          await setLaunchMode(tx, gate.address, body.mode);
          output = { ...output, mode: body.mode };
          detail = { ...detail, mode: body.mode };
          break;
        }
        default: throw new BetaError('unknown_action', 400);
      }
      await audit(tx, gate.address, `beta_${action}`, detail);
      return output;
    });
    return NextResponse.json(result, { headers: betaNoStore });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'
      && 'constraint' in error && error.constraint === 'beta_invite_codes_code_hash_key') {
      return NextResponse.json({ error: 'invite_code_in_use' }, { status: 409, headers: betaNoStore });
    }
    return NextResponse.json({ error: error instanceof BetaError ? error.code : 'beta_action_failed' }, { status: error instanceof BetaError ? error.status : 503, headers: betaNoStore });
  }
}
