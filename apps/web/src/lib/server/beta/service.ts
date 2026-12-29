import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { Db } from '../rewards/db';
import { recordAppActivity } from '../activity/ingest';

export type BetaMode = 'INVITE_ONLY' | 'PUBLIC';
export class BetaError extends Error {
  constructor(public code: string, public status: number) { super(code); }
}

const normalizeCode = (value: string) => value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
const hashCode = (value: string) => createHash('sha256').update(normalizeCode(value)).digest('hex');
const encryptionKey = () => {
  const secret = process.env.BETA_SESSION_KEY?.trim() || process.env.BETA_SESSION_SECRET?.trim() || '';
  if (secret.length < 32) throw new BetaError('beta_not_configured', 503);
  return createHash('sha256').update(`perpsx-beta-referral:v1:${secret}`).digest();
};
const INVITE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const makeCode = () => Array.from({ length: 12 }, () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)]).join('');

function encryptCode(code: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

function decryptCode(value: string): string {
  try {
    const [iv, tag, encrypted] = value.split('.').map((part) => Buffer.from(part, 'base64url'));
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    throw new BetaError('beta_not_configured', 503);
  }
}

export async function ensureBetaUser(db: Db, privySubject: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `insert into beta_users (id, privy_subject) values ($1, $2)
     on conflict (privy_subject) do update set last_seen_at = now()
     returning id`, [randomUUID(), privySubject]);
  if (!rows[0]) throw new BetaError('beta_unavailable', 503);
  return rows[0].id;
}

export async function currentBetaMode(db: Db): Promise<BetaMode> {
  // Public launch can be forced by deployment config during the invite-gate
  // retirement. This leaves all existing invite/KOL attribution records intact
  // while making new access independent of an invite entitlement.
  if (process.env.BETA_INVITES_DISABLED?.trim().toLowerCase() === 'true') return 'PUBLIC';
  const rows = await db.query<{ mode: BetaMode }>('select mode from beta_launch_mode where singleton = true');
  if (!rows[0] || !['INVITE_ONLY', 'PUBLIC'].includes(rows[0].mode)) throw new BetaError('beta_unavailable', 503);
  return rows[0].mode;
}

export interface BetaAccess {
  mode: BetaMode;
  entitled: boolean;
  recoveryOnly: boolean;
  inviteRequired: boolean;
  revoked: boolean;
  source: 'invite' | 'referral' | 'operator' | null;
}

export async function betaAccess(db: Db, userId: string): Promise<BetaAccess> {
  const [mode, users, rows] = await Promise.all([
    currentBetaMode(db),
    db.query<{ erased_at: string | null }>('select erased_at from beta_users where id = $1', [userId]),
    db.query<{ status: string; source: BetaAccess['source'] }>(
      'select status, source from beta_entitlements where user_id = $1', [userId]),
  ]);
  if (!users[0] || users[0].erased_at) throw new BetaError('beta_identity_unavailable', 401);
  const active = rows[0]?.status === 'active';
  const revoked = rows[0]?.status === 'revoked';
  const inviteRequired = !active && !revoked && mode === 'INVITE_ONLY';
  return {
    mode,
    entitled: !revoked && (mode === 'PUBLIC' || active),
    // Accounts without beta access still need the least-privilege path to
    // cancel orders, reduce exposure and withdraw. This also covers existing
    // traders whose identities predate beta entitlement records.
    recoveryOnly: revoked || inviteRequired,
    inviteRequired,
    revoked,
    source: rows[0]?.source ?? null,
  };
}

export async function betaProfile(db: Db, userId: string) {
  const access = await betaAccess(db, userId);
  if (access.mode === 'PUBLIC') {
    return { ...access, referral: { allowance: 0, used: 0, remaining: 0, codes: [], code: null } };
  }
  if (access.entitled) await db.tx((tx) => ensureReferralAllowanceAndCodes(tx, userId, null, true));
  const [allowanceRows, codeRows] = await Promise.all([
    db.query<{ allowance: number; used: number }>('select allowance, used from beta_referral_allowances where user_id = $1', [userId]),
    db.query<{ id: number; code_ciphertext: string; redeemed_count: number; max_redemptions: number; expires_at: string | null; disabled_at: string | null }>(
      `select id, code_ciphertext, redeemed_count, max_redemptions, expires_at, disabled_at from beta_invite_codes where owner_user_id = $1 and kind = 'referral'
       order by id`, [userId]),
  ]);
  const allowance = Number(allowanceRows[0]?.allowance ?? 0);
  const used = Number(allowanceRows[0]?.used ?? 0);
  const codes = access.entitled ? codeRows.map((row) => ({
    id: Number(row.id), status: row.disabled_at ? 'disabled' as const : row.expires_at && new Date(row.expires_at).getTime() <= Date.now() ? 'expired' as const : Number(row.redeemed_count) >= Number(row.max_redemptions) ? 'redeemed' as const : 'available' as const,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    code: !row.disabled_at && (!row.expires_at || new Date(row.expires_at).getTime() > Date.now()) && Number(row.redeemed_count) < Number(row.max_redemptions) ? decryptCode(row.code_ciphertext) : null,
  })) : [];
  const availableCodes = codes.flatMap((row) => row.code ? [row.code] : []);
  return { ...access, referral: { allowance, used, remaining: Math.max(0, allowance - used), codes, code: availableCodes[0] ?? null } };
}

async function ensureReferralAllowanceAndCodes(db: Db, userId: string, actor: string | null, createDefault: boolean) {
  if (createDefault) {
    await db.query(`insert into beta_referral_allowances (user_id, allowance, used, updated_by)
        values ($1, 3, 0, $2) on conflict (user_id) do nothing`, [userId, actor ?? 'system:beta-default']);
  }
  const [allowanceRow] = await db.query<{ allowance: number; used: number }>(
    'select allowance, used from beta_referral_allowances where user_id = $1 for update', [userId]);
  if (!allowanceRow) return;
  const remaining = Math.max(0, Number(allowanceRow.allowance) - Number(allowanceRow.used));
  const active = await db.query<{ id: number; redeemed_count: number; max_redemptions: number }>(
    `select id, redeemed_count, max_redemptions from beta_invite_codes
       where owner_user_id = $1 and kind = 'referral' and disabled_at is null order by id for update`, [userId]);
  // A pre-existing shared code can retain only one further redemption.
  let usable = 0;
  for (const row of active) {
    if (usable >= remaining) {
      await db.query('update beta_invite_codes set disabled_at = now() where id = $1', [row.id]);
    } else if (Number(row.redeemed_count) < Number(row.max_redemptions)) {
      if (Number(row.max_redemptions) !== Number(row.redeemed_count) + 1) {
        await db.query('update beta_invite_codes set max_redemptions = $2 where id = $1', [row.id, Number(row.redeemed_count) + 1]);
      }
      usable++;
    }
  }
  for (let i = usable; i < remaining; i++) {
    const code = makeCode();
    await db.query(`insert into beta_invite_codes (code_hash, code_ciphertext, kind, owner_user_id, max_redemptions)
        values ($1, $2, 'referral', $3, 1)`, [hashCode(code), encryptCode(code), userId]);
  }
  if (remaining > 0) await recordAppActivity(db, { type: 'invite_created', ref: `referral-invites-issued:${userId}:${Date.now()}`, reason: 'user_allowance' });
}

export async function redeemBetaCode(db: Db, userId: string, rawCode: string) {
  const normalized = normalizeCode(rawCode);
  // New generated codes are 12 characters. Leave the wider bound in place so
  // already-issued PX-prefixed codes remain redeemable.
  if (normalized.length < 12 || normalized.length > 64) throw new BetaError('invite_invalid', 400);
  return db.tx(async (tx) => {
    const user = await tx.query<{ id: string }>('select id from beta_users where id = $1 for update', [userId]);
    if (!user.length) throw new BetaError('unauthenticated', 401);
    const prior = await tx.query<{ status: string }>('select status from beta_entitlements where user_id = $1', [userId]);
    if (prior[0]?.status === 'active') return { status: 'already_admitted' as const };
    if (prior[0]?.status === 'revoked') throw new BetaError('access_revoked', 403);
    if (await currentBetaMode(tx) === 'PUBLIC') return { status: 'public_access' as const };

    const found = await tx.query<{
      id: number; kind: 'admin' | 'referral'; owner_user_id: string | null; max_redemptions: number;
      redeemed_count: number; expires_at: string | null; disabled_at: string | null;
    }>(`select id, kind, owner_user_id, max_redemptions, redeemed_count, expires_at, disabled_at
        from beta_invite_codes where code_hash = $1 for update`, [hashCode(normalized)]);
    const code = found[0];
    if (!code) throw new BetaError('invite_invalid', 400);
    if (code.disabled_at) throw new BetaError('invite_disabled', 410);
    if (code.expires_at && new Date(code.expires_at).getTime() <= Date.now()) throw new BetaError('invite_expired', 410);
    if (code.redeemed_count >= code.max_redemptions) throw new BetaError('invite_exhausted', 410);

    let referrer: string | null = null;
    if (code.kind === 'referral') {
      if (!code.owner_user_id || code.owner_user_id === userId) throw new BetaError('invite_invalid', 400);
      const owner = await tx.query<{ status: string }>('select status from beta_entitlements where user_id = $1 for update', [code.owner_user_id]);
      if (owner[0]?.status !== 'active') throw new BetaError('invite_disabled', 410);
      const consumed = await tx.query<{ user_id: string }>(
        `update beta_referral_allowances set used = used + 1, updated_at = now()
         where user_id = $1 and used < allowance returning user_id`, [code.owner_user_id]);
      if (!consumed.length) throw new BetaError('invite_exhausted', 410);
      await tx.query('update beta_invite_codes set redeemed_count = redeemed_count + 1 where id = $1', [code.id]);
      referrer = code.owner_user_id;
    } else {
      await tx.query('update beta_invite_codes set redeemed_count = redeemed_count + 1 where id = $1', [code.id]);
    }
    await tx.query(
      `insert into beta_entitlements (user_id, status, source) values ($1, 'active', $2)
       on conflict (user_id) do nothing`, [userId, code.kind === 'admin' ? 'invite' : 'referral']);
    await tx.query('insert into beta_redemptions (user_id, invite_id, referred_by_user_id) values ($1, $2, $3)', [userId, code.id, referrer]);
    await ensureReferralAllowanceAndCodes(tx, userId, null, true);
    await recordAppActivity(tx, { type: 'invite_redeemed', ref: `beta-redemption:${userId}`, reason: code.kind }, null);
    await recordAppActivity(tx, { type: 'access_granted', ref: `beta-access-granted:${userId}`, reason: code.kind }, null);
    return { status: 'admitted' as const };
  });
}

export async function createAdminInvite(db: Db, actor: string, input: { maxRedemptions: number; expiresAt: string | null; customCode?: string | null }) {
  const max = Math.floor(input.maxRedemptions);
  if (!Number.isFinite(max) || max < 1 || max > 10_000) throw new BetaError('invalid_redemption_limit', 400);
  let expiresAt: Date | null = null;
  if (input.expiresAt) {
    expiresAt = new Date(input.expiresAt);
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) throw new BetaError('invalid_expiry', 400);
  }
  let code = makeCode();
  if (input.customCode?.trim()) {
    const candidate = input.customCode.trim().toUpperCase();
    const normalized = normalizeCode(candidate);
    // Keep custom codes compatible with redemption's normalization while
    // allowing readable words, numbers, and optional separators.
    if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(candidate) || normalized.length < 12 || normalized.length > 32) {
      throw new BetaError('invalid_custom_invite_code', 400);
    }
    const [existing] = await db.query<{ id: number }>('select id from beta_invite_codes where code_hash = $1 limit 1', [hashCode(candidate)]);
    if (existing) throw new BetaError('invite_code_in_use', 409);
    code = candidate;
  }
  await db.query(
    `insert into beta_invite_codes (code_hash, kind, max_redemptions, expires_at, created_by)
     values ($1, 'admin', $2, $3, $4)`, [hashCode(code), max, expiresAt?.toISOString() ?? null, actor]);
  await recordAppActivity(db, { type: 'invite_created', ref: `admin-invite:${actor}:${Date.now()}` });
  return { code, maxRedemptions: max, expiresAt: expiresAt?.toISOString() ?? null };
}

export async function createKolInviteBatch(db: Db, actor: string, input: {
  campaignId: number; linkId: number | null; count: number; expiresAt: string | null; reason: string;
  mode?: 'single_use' | 'shared';
}) {
  const campaignId = Number(input.campaignId);
  const count = Number(input.count);
  const mode = input.mode ?? 'single_use';
  if (mode !== 'single_use' && mode !== 'shared') throw new BetaError('invalid_invite_mode', 400);
  if (!Number.isSafeInteger(campaignId) || campaignId < 1) throw new BetaError('kol_campaign_not_found', 404);
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw new BetaError('invalid_batch_size', 400);
  if (input.reason.trim().length < 5) throw new BetaError('reason_required', 400);
  let expiresAt: Date | null = null;
  if (input.expiresAt) {
    expiresAt = new Date(input.expiresAt);
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now() || expiresAt.getTime() > Date.now() + 90 * 86400_000) {
      throw new BetaError('invalid_expiry', 400);
    }
  }
  const [campaign] = await db.query(`select id from kol_campaigns where id = $1 and status = 'active'
      and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())`, [campaignId]);
  if (!campaign) throw new BetaError('kol_campaign_not_found', 404);
  if (input.linkId !== null) {
    const [link] = await db.query('select id from kol_links where id = $1 and campaign_id = $2 and active = true', [input.linkId, campaignId]);
    if (!link) throw new BetaError('kol_link_not_found', 404);
  } else if (mode === 'shared') {
    throw new BetaError('kol_link_not_found', 404);
  }
  const [batch] = await db.query<{ id: number }>(`insert into kol_invite_batches
      (campaign_id, link_id, created_by, audit_reason, expires_at) values ($1,$2,$3,$4,$5) returning id`,
      [campaignId, input.linkId, actor, input.reason.trim().slice(0, 500), expiresAt?.toISOString() ?? null]);
  if (!batch) throw new BetaError('beta_unavailable', 503);
  const codes: string[] = [];
  const codeCount = mode === 'shared' ? 1 : count;
  const maxRedemptions = mode === 'shared' ? count : 1;
  for (let i = 0; i < codeCount; i++) {
    const code = makeCode();
    await db.query(`insert into beta_invite_codes
        (code_hash, kind, max_redemptions, expires_at, created_by, kol_batch_id)
        values ($1,'admin',$2,$3,$4,$5)`, [hashCode(code), maxRedemptions, expiresAt?.toISOString() ?? null, actor, batch.id]);
    codes.push(code);
  }
  await recordAppActivity(db, { type: 'invite_created', ref: `kol-invite-batch:${batch.id}` });
  return { batchId: Number(batch.id), campaignId, linkId: input.linkId, mode, count, codeCount, maxRedemptions, expiresAt: expiresAt?.toISOString() ?? null, codes };
}

export async function listKolInviteBatches(db: Db, campaignId: number) {
  const rows = await db.query<Record<string, unknown>>(`select b.id, b.campaign_id, b.link_id, b.created_by, b.expires_at, b.created_at,
      count(i.id)::int as code_count, coalesce(sum(i.redeemed_count), 0)::int as redeemed,
      coalesce(sum(greatest(i.max_redemptions - i.redeemed_count, 0)) filter (where i.disabled_at is null and (i.expires_at is null or i.expires_at > now())), 0)::int as available,
      coalesce(sum(i.max_redemptions), 0)::int as max_redemptions,
      case when coalesce(max(i.max_redemptions), 1) > 1 then 'shared' else 'single_use' end as mode
    from kol_invite_batches b left join beta_invite_codes i on i.kol_batch_id = b.id
    where b.campaign_id = $1 group by b.id order by b.created_at desc limit 100`, [campaignId]);
  return rows.map((r) => ({ id: Number(r.id), campaignId: Number(r.campaign_id), linkId: r.link_id === null ? null : Number(r.link_id),
    createdBy: r.created_by, expiresAt: r.expires_at ? new Date(r.expires_at as string).toISOString() : null,
    createdAt: new Date(r.created_at as string).toISOString(), count: Number(r.code_count), codeCount: Number(r.code_count),
    maxRedemptions: Number(r.max_redemptions), mode: r.mode as 'single_use' | 'shared', redeemed: Number(r.redeemed), available: Number(r.available) }));
}

export async function disableKolInviteBatch(db: Db, batchId: number) {
  const rows = await db.query(`update beta_invite_codes set disabled_at = coalesce(disabled_at, now())
    where kol_batch_id = $1 and disabled_at is null and redeemed_count < max_redemptions returning id`, [batchId]);
  return rows.length;
}

export async function setLaunchMode(db: Db, actor: string, mode: BetaMode): Promise<void> {
  if (mode === 'INVITE_ONLY' && process.env.BETA_INVITES_DISABLED?.trim().toLowerCase() === 'true') {
    throw new BetaError('invite_gate_retired', 409);
  }
  if (mode !== 'INVITE_ONLY' && mode !== 'PUBLIC') throw new BetaError('invalid_launch_mode', 400);
  await db.query(
    `update beta_launch_mode set mode = $1, updated_by = $2, updated_at = now() where singleton = true`, [mode, actor]);
}

export async function grantUserAccess(db: Db, actor: string, userId: string): Promise<void> {
  const exists = await db.query('select id from beta_users where id = $1 and erased_at is null', [userId]);
  if (!exists.length) throw new BetaError('beta_user_not_found', 404);
  await db.query(
    `insert into beta_entitlements (user_id, status, source, granted_by)
     values ($1, 'active', 'operator', $2)
     on conflict (user_id) do update set status = 'active', source = 'operator', granted_at = now(), granted_by = excluded.granted_by, revoked_at = null, revoked_by = null, revoked_reason = null`,
    [userId, actor]);
  await ensureReferralAllowanceAndCodes(db, userId, actor, true);
  await recordAppActivity(db, { type: 'access_granted', ref: `operator-access-granted:${userId}:${Date.now()}` });
}

export async function revokeUserAccess(db: Db, actor: string, userId: string, reason: string): Promise<void> {
  const result = await db.query(
    `update beta_entitlements set status = 'revoked', revoked_at = now(), revoked_by = $2, revoked_reason = $3
     where user_id = $1 and status = 'active' returning user_id`, [userId, actor, reason.trim().slice(0, 500)]);
  if (!result.length) throw new BetaError('active_entitlement_not_found', 404);
  await db.query(`update beta_invite_codes set disabled_at = coalesce(disabled_at, now())
    where owner_user_id = $1 and kind = 'referral' and redeemed_count < max_redemptions`, [userId]);
  await recordAppActivity(db, { type: 'access_revoked', ref: `operator-access-revoked:${userId}:${Date.now()}` });
}

export async function setReferralAllowance(db: Db, actor: string, userId: string, allowance: number) {
  const next = Math.floor(allowance);
  if (!Number.isFinite(next) || next < 0 || next > 100) throw new BetaError('invalid_allowance', 400);
  return db.tx(async (tx) => {
    const entitled = await tx.query<{ status: string }>('select status from beta_entitlements where user_id = $1 for update', [userId]);
    if (entitled[0]?.status !== 'active') throw new BetaError('active_entitlement_required', 409);
    const rows = await tx.query<{ used: number }>(
      `insert into beta_referral_allowances (user_id, allowance, used, updated_by)
       values ($1, $2, 0, $3)
       on conflict (user_id) do update set allowance = excluded.allowance, updated_by = excluded.updated_by, updated_at = now()
       where excluded.allowance >= beta_referral_allowances.used
       returning used`, [userId, next, actor]);
    if (!rows.length) throw new BetaError('allowance_below_already_used', 409);
    await ensureReferralAllowanceAndCodes(tx, userId, actor, false);
    const codes = await tx.query<{ code_ciphertext: string }>(`select code_ciphertext from beta_invite_codes
      where owner_user_id = $1 and kind = 'referral' and disabled_at is null and redeemed_count < max_redemptions order by id`, [userId]);
    const values = codes.flatMap(({ code_ciphertext }) => code_ciphertext ? [decryptCode(code_ciphertext)] : []);
    return { allowance: next, used: Number(rows[0].used), codes: values, code: values[0] ?? null };
  });
}

export async function listBetaUsers(db: Db, limit = 200) {
  const rows = await db.query<{
    id: string; created_at: string; last_seen_at: string; status: string | null; source: string | null;
    allowance: number | null; used: number | null;
  }>(`select u.id, u.created_at, u.last_seen_at, e.status, e.source, a.allowance, a.used
      from beta_users u left join beta_entitlements e on e.user_id = u.id
      left join beta_referral_allowances a on a.user_id = u.id
      where u.erased_at is null order by u.last_seen_at desc limit $1`, [Math.max(1, Math.min(500, limit))]);
  return rows.map((row) => ({
    id: row.id, createdAt: new Date(row.created_at).toISOString(), lastSeenAt: new Date(row.last_seen_at).toISOString(),
    status: row.status, source: row.source, allowance: Number(row.allowance ?? 0), used: Number(row.used ?? 0),
  }));
}

export async function listBetaInvites(db: Db) {
  const rows = await db.query<{
    id: number; kind: string; max_redemptions: number; redeemed_count: number; expires_at: string | null;
    disabled_at: string | null; created_by: string | null; created_at: string; status: 'active' | 'disabled' | 'expired' | 'exhausted';
  }>(`select id, kind, max_redemptions, redeemed_count, expires_at, disabled_at, created_by, created_at,
      case when disabled_at is not null then 'disabled'
        when expires_at is not null and expires_at <= now() then 'expired'
        when redeemed_count >= max_redemptions then 'exhausted'
        else 'active' end as status
      from beta_invite_codes where kind = 'admin' order by created_at desc limit 100`);
  return rows.map((row) => ({
    id: Number(row.id), kind: row.kind, maxRedemptions: Number(row.max_redemptions), redeemed: Number(row.redeemed_count),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    disabled: !!row.disabled_at,
    status: row.status,
    createdBy: row.created_by, createdAt: new Date(row.created_at).toISOString(),
  }));
}

export async function disableAdminInvite(db: Db, id: number): Promise<void> {
  const rows = await db.query('update beta_invite_codes set disabled_at = now() where id = $1 and kind = \'admin\' returning id', [id]);
  if (!rows.length) throw new BetaError('invite_not_found', 404);
}
