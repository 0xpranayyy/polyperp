import { NextResponse, type NextRequest } from 'next/server';
import { BetaError, createKolInviteBatch, disableKolInviteBatch, listKolInviteBatches } from '@/lib/server/beta/service';
import { betaNoStore } from '@/lib/server/beta/http';
import { gateBetaAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { assertSameOrigin } from '@/lib/server/rewards/http';
import { RewardsError } from '@/lib/server/rewards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function campaignId(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const value = Number(id);
  if (!Number.isSafeInteger(value) || value < 1) throw new BetaError('kol_campaign_not_found', 404);
  return value;
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await gateBetaAdmin(req);
  if (!gate.ok) return gate.response;
  try {
    const db = await rewardsDb();
    return NextResponse.json({ batches: await listKolInviteBatches(db, await campaignId(ctx)) }, { headers: betaNoStore });
  } catch (error) {
    return NextResponse.json({ error: error instanceof BetaError ? error.code : 'beta_unavailable' }, { status: error instanceof BetaError ? error.status : 503, headers: betaNoStore });
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await gateBetaAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try { assertSameOrigin(req); } catch (error) {
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
    throw error;
  }
  try {
    const body = await req.json();
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    const db = await rewardsDb();
    const mode = body.mode === undefined ? 'single_use' : body.mode;
    if (mode !== 'single_use' && mode !== 'shared') throw new BetaError('invalid_invite_mode', 400);
    const result = await db.tx(async (tx) => {
      const value = await createKolInviteBatch(tx, gate.address, {
        campaignId: await campaignId(ctx), linkId: body.linkId == null || body.linkId === '' ? null : Number(body.linkId),
        count: Number(body.count), expiresAt: typeof body.expiresAt === 'string' && body.expiresAt ? body.expiresAt : null, reason,
        mode,
      });
      await audit(tx, gate.address, 'kol_invite_batch_created', { reason, batchId: value.batchId, campaignId: value.campaignId, linkId: value.linkId, mode: value.mode, codeCount: value.codeCount, maxRedemptions: value.maxRedemptions, expiresAt: value.expiresAt });
      return value;
    });
    return NextResponse.json(result, { headers: betaNoStore });
  } catch (error) {
    return NextResponse.json({ error: error instanceof BetaError ? error.code : 'beta_action_failed' }, { status: error instanceof BetaError ? error.status : 503, headers: betaNoStore });
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await gateBetaAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try { assertSameOrigin(req); } catch (error) {
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: betaNoStore });
    throw error;
  }
  try {
    const body = await req.json();
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    const id = await campaignId(ctx);
    if (reason.length < 5) throw new BetaError('reason_required', 400);
    const db = await rewardsDb();
    const bodyId = Number(body.batchId);
    if (!Number.isSafeInteger(bodyId) || bodyId < 1) throw new BetaError('kol_batch_not_found', 404);
    const changed = await db.tx(async (tx) => {
      const [batch] = await tx.query('select id from kol_invite_batches where id = $1 and campaign_id = $2 for update', [bodyId, id]);
      if (!batch) throw new BetaError('kol_batch_not_found', 404);
      const count = await disableKolInviteBatch(tx, bodyId);
      await audit(tx, gate.address, 'kol_invite_batch_disabled', { reason, batchId: bodyId, disabledCodes: count });
      return count;
    });
    return NextResponse.json({ ok: true, disabledCodes: changed }, { headers: betaNoStore });
  } catch (error) {
    return NextResponse.json({ error: error instanceof BetaError ? error.code : 'beta_action_failed' }, { status: error instanceof BetaError ? error.status : 503, headers: betaNoStore });
  }
}
