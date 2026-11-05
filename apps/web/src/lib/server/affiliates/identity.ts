import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { createPublicClient, http, type Hex } from "viem";
import type { Db } from "../rewards/db";
import { RewardsError } from "./errors";
import { readKolCookie } from "../kol-attribution";

export const enabled = () => process.env.AFFILIATES_ENABLED === "true";
export const addressOf = (value: unknown): string => {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value))
    throw new RewardsError("invalid_wallet", 400);
  return value.toLowerCase();
};
export function fingerprint(address: string) {
  const secret = process.env.PERPS_BUILDER_TRADER_HASH_SECRET?.trim();
  if (!secret || secret.length < 32)
    throw new RewardsError("affiliate_identity_not_configured", 503);
  return createHmac("sha256", secret).update(addressOf(address)).digest("hex");
}
export async function log(
  db: Db,
  actor: string,
  action: string,
  detail: Record<string, unknown>,
) {
  await db.query(
    "insert into affiliate_audit(actor,action,detail) values($1,$2,$3::jsonb)",
    [actor, action, JSON.stringify(detail)],
  );
}
export async function partnerFor(db: Db, address: string) {
  const [row] = await db.query<{
    id: number;
    status: string;
    creator_id: number;
  }>(
    `select p.id,p.status,p.creator_id from affiliate_partners p
    join affiliate_wallets w on w.partner_id=p.id where w.address=$1 and w.verified_at is not null`,
    [addressOf(address)],
  );
  if (!row || row.status !== "active")
    throw new RewardsError("affiliate_access_denied", 403);
  return Number(row.id);
}
export async function onboard(
  db: Db,
  actor: string,
  input: {
    creatorId: number;
    wallet: string;
    kind: string;
    socials?: Record<string, string>;
  },
) {
  const wallet = addressOf(input.wallet);
  if (
    !["kol", "affiliate", "ambassador", "community", "bd"].includes(input.kind)
  )
    throw new RewardsError("invalid_partner_kind", 400);
  const socials = input.socials ?? {};
  if (
    JSON.stringify(socials).length > 4000 ||
    Object.values(socials).some(
      (s) => typeof s !== "string" || !/^https:\/\//.test(s),
    )
  )
    throw new RewardsError("invalid_socials", 400);
  return db.tx(async (tx) => {
    const [p] = await tx.query<{ id: number }>(
      "insert into affiliate_partners(creator_id,kind,socials) values($1,$2,$3::jsonb) returning id",
      [input.creatorId, input.kind, JSON.stringify(socials)],
    );
    await tx.query(
      "insert into affiliate_wallets(address,partner_id) values($1,$2)",
      [wallet, p.id],
    );
    await log(tx, actor, "partner_onboarded", { partnerId: p.id, wallet });
    return Number(p.id);
  });
}
export async function walletChallenge(db: Db, address: string, origin: string) {
  const wallet = addressOf(address);
  const [row] = await db.query<{ partner_id: number }>(
    "select partner_id from affiliate_wallets where address=$1",
    [wallet],
  );
  if (!row) throw new RewardsError("wallet_not_invited", 403);
  const nonce = randomBytes(32).toString("hex");
  const message = `PerpsX affiliate wallet verification\nOrigin: ${origin}\nPartner: ${row.partner_id}\nWallet: ${wallet}\nNonce: ${nonce}\nThis signature verifies ownership. It authorizes no transfer.`;
  await db.query(
    "insert into affiliate_challenges(nonce,address,partner_id,message,expires_at) values($1,$2,$3,$4,now()+interval '5 minutes')",
    [nonce, wallet, row.partner_id, message],
  );
  return { nonce, message };
}
export async function verifyWallet(
  db: Db,
  address: string,
  nonce: string,
  signature: Hex,
  verify?: (message: string) => Promise<boolean>,
  userId?: string,
) {
  const wallet = addressOf(address);
  const [c] = await db.query<{ message: string; partner_id: number }>(
    `select message,partner_id from affiliate_challenges
    where nonce=$1 and address=$2 and purpose='partner' and consumed_at is null and expires_at>now()`,
    [nonce, wallet],
  );
  if (!c) throw new RewardsError("challenge_expired", 401);
  const valid = await (verify
    ? verify(c.message)
    : createPublicClient({
        transport: http(
          process.env.NEXT_PUBLIC_RPC_URL || "https://polygon.drpc.org",
        ),
      }).verifyMessage({
        address: wallet as Hex,
        message: c.message,
        signature,
      }));
  if (!valid) throw new RewardsError("signature_invalid", 401);
  return db.tx(async (tx) => {
    if (userId) {
      await tx.query("select pg_advisory_xact_lock(hashtext($1))", [
        `affiliate-user:${userId}`,
      ]);
      const [different] = await tx.query(
        "select 1 from affiliate_wallets where user_id=$1 and partner_id<>$2",
        [userId, c.partner_id],
      );
      const [referred] = await tx.query(
        "select 1 from affiliate_referrals where user_id=$1 or address=$2",
        [userId, wallet],
      );
      if (different || referred)
        throw new RewardsError("identity_already_associated", 409);
    }
    const used = await tx.query(
      "update affiliate_challenges set consumed_at=now() where nonce=$1 and address=$2 and consumed_at is null and expires_at>now() returning nonce",
      [nonce, wallet],
    );
    if (!used.length) throw new RewardsError("challenge_expired", 401);
    const updated = await tx.query(
      "update affiliate_wallets set verified_at=now(),user_id=coalesce($3,user_id) where address=$1 and partner_id=$2 returning address",
      [wallet, c.partner_id, userId ?? null],
    );
    if (!updated.length) throw new RewardsError("wallet_not_invited", 403);
    // Operator approval is separate; a signature cannot activate the partner.
    await log(tx, wallet, "wallet_verified", { partnerId: c.partner_id });
    return Number(c.partner_id);
  });
}

/** Both beta identity and signed-wallet session come from server-verified cookies, never request JSON. */
export async function claimReferral(
  db: Db,
  userId: string,
  address: string,
  cookie: string | undefined,
  now = Date.now(),
) {
  const wallet = addressOf(address);
  const touch = readKolCookie(cookie, now);
  if (!touch) return { status: "no_touch" };
  const hash = fingerprint(wallet);
  return db.tx(async (tx) => {
    // Serialize all claims for this platform identity and wallet, including conflicting links.
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [
      `affiliate-user:${userId}`,
    ]);
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [
      `affiliate-wallet:${wallet}`,
    ]);
    const [link] = await tx.query<{ partner_id: number; campaign_id: number }>(
      `select p.id as partner_id,c.id as campaign_id
      from kol_links l join kol_campaigns c on c.id=l.campaign_id join kol_creators k on k.id=c.creator_id
      join affiliate_partners p on p.creator_id=k.id
      where l.id=$1 and l.active and c.status='active' and k.status='active' and p.status='active'
        and (c.starts_at is null or c.starts_at<=to_timestamp($2/1000.0))
        and (c.ends_at is null or c.ends_at>now())`,
      [touch.linkId, touch.clickedAt],
    );
    const evidence = async (status: string) => {
      await tx.query(
        `insert into affiliate_evidence(user_id,address,partner_id,action,reason,detail)
        values($1,$2,$3,'claim',$4,$5::jsonb)`,
        [
          userId,
          wallet,
          link?.partner_id ?? null,
          status,
          JSON.stringify({
            linkId: touch.linkId,
            touchedAt: new Date(touch.clickedAt).toISOString(),
            policy: "first_signed_touch_v1",
          }),
        ],
      );
      return { status };
    };
    if (!link) return evidence("inactive_or_expired");
    const [prior] = await tx.query(
      "select id from affiliate_referrals where user_id=$1 or address=$2",
      [userId, wallet],
    );
    if (prior) return evidence("duplicate_or_conflict");
    const [user] = await tx.query<{
      created_at: string;
      erased_at: string | null;
    }>("select created_at,erased_at from beta_users where id=$1", [userId]);
    if (
      !user ||
      user.erased_at ||
      new Date(user.created_at).getTime() < touch.clickedAt
    )
      return evidence("existing_user");
    const [existing] = await tx.query(
      `select 1 from rewards_accounts where address=$1 and joined_at<to_timestamp($2/1000.0)
      union all select 1 from activity_events where address=$1 and at<to_timestamp($2/1000.0)
      union all select 1 from user_prefs where address=$1 and updated_at<$2
      union all select 1 from perps_builder_earnings where trader_fingerprint=$3 and occurred_at<to_timestamp($2/1000.0) limit 1`,
      [wallet, touch.clickedAt, hash],
    );
    if (existing) return evidence("existing_wallet");
    const [self] = await tx.query(
      "select address from affiliate_wallets where address=$1 or user_id=$2",
      [wallet, userId],
    );
    if (self) return evidence("partner_wallet");
    const [sameIdentity] = await tx.query(
      `select r.id from affiliate_referrals r join affiliate_wallets w on w.address=r.address where r.user_id=$1`,
      [userId],
    );
    if (sameIdentity) return evidence("self_referral");
    const rows = await tx.query<{ id: number }>(
      `insert into affiliate_referrals(user_id,address,fingerprint,partner_id,campaign_id,link_id,registered_at,touch_at)
      values($1,$2,$3,$4,$5,$6,$7,to_timestamp($8/1000.0)) on conflict do nothing returning id`,
      [
        userId,
        wallet,
        hash,
        link.partner_id,
        link.campaign_id,
        touch.linkId,
        user.created_at,
        touch.clickedAt,
      ],
    );
    if (!rows.length) return evidence("duplicate_or_conflict");
    await tx.query(
      `insert into affiliate_registrations(user_id,partner_id,campaign_id,link_id,registered_at,touch_at) values($1,$2,$3,$4,$5,to_timestamp($6/1000.0)) on conflict do nothing`,
      [
        userId,
        link.partner_id,
        link.campaign_id,
        touch.linkId,
        user.created_at,
        touch.clickedAt,
      ],
    );
    await tx.query(
      "insert into affiliate_user_wallets(address,fingerprint,referral_id) values($1,$2,$3)",
      [wallet, hash, rows[0].id],
    );
    await evidence("verified");
    // New identity may arrive after receipts: release inbox rows awaiting a relationship.
    await tx.query(
      "update affiliate_events set next_attempt_at=now() where fingerprint=$1 and processed_at is null and not dead_letter",
      [hash],
    );
    return { status: "verified", referralId: Number(rows[0].id) };
  });
}

/** An additional trading wallet requires fresh proof and the same platform identity. */
export async function referralWalletChallenge(
  db: Db,
  userId: string,
  address: string,
  origin: string,
) {
  const wallet = addressOf(address);
  const [r] = await db.query<{ id: number; partner_id: number }>(
    "select id,partner_id from affiliate_referrals where user_id=$1",
    [userId],
  );
  if (!r) throw new RewardsError("referral_not_found", 404);
  const nonce = randomBytes(32).toString("hex");
  const message = `PerpsX referral wallet association\nOrigin: ${origin}\nReferral: ${r.id}\nWallet: ${wallet}\nNonce: ${nonce}\nThis signature proves ownership. It creates no additional referral credit.`;
  await db.query(
    `insert into affiliate_challenges(nonce,address,partner_id,message,purpose,user_id,expires_at)
  values($1,$2,$3,$4,'referral_wallet',$5,now()+interval '5 minutes')`,
    [nonce, wallet, r.partner_id, message, userId],
  );
  return { nonce, message };
}
export async function associateReferralWallet(
  db: Db,
  userId: string,
  address: string,
  nonce: string,
  signature: Hex,
  verify?: (message: string) => Promise<boolean>,
) {
  const wallet = addressOf(address),
    hash = fingerprint(wallet);
  const [c] = await db.query<{ message: string }>(
    `select message from affiliate_challenges where nonce=$1 and address=$2 and user_id=$3 and purpose='referral_wallet' and consumed_at is null and expires_at>now()`,
    [nonce, wallet, userId],
  );
  if (!c) throw new RewardsError("challenge_expired", 401);
  const valid = await (verify
    ? verify(c.message)
    : createPublicClient({
        transport: http(
          process.env.NEXT_PUBLIC_RPC_URL || "https://polygon.drpc.org",
        ),
      }).verifyMessage({
        address: wallet as Hex,
        message: c.message,
        signature,
      }));
  if (!valid) throw new RewardsError("signature_invalid", 401);
  return db.tx(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [
      `affiliate-wallet:${wallet}`,
    ]);
    const [r] = await tx.query<{
      id: number;
      partner_id: number;
      registered_at: string;
    }>(
      "select id,partner_id,registered_at from affiliate_referrals where user_id=$1",
      [userId],
    );
    if (!r) throw new RewardsError("referral_not_found", 404);
    const [partner] = await tx.query(
      "select 1 from affiliate_wallets where address=$1 or user_id=$2",
      [wallet, userId],
    );
    const [existing] = await tx.query(
      `select 1 from perps_builder_earnings where trader_fingerprint=$1 and occurred_at<$2
    union all select 1 from rewards_accounts where address=$3 and joined_at<$2 limit 1`,
      [hash, r.registered_at, wallet],
    );
    if (partner || existing) throw new RewardsError("wallet_not_eligible", 409);
    const used = await tx.query(
      "update affiliate_challenges set consumed_at=now() where nonce=$1 and consumed_at is null and expires_at>now() returning nonce",
      [nonce],
    );
    if (!used.length) throw new RewardsError("challenge_expired", 401);
    await tx.query(
      "insert into affiliate_user_wallets(address,fingerprint,referral_id) values($1,$2,$3)",
      [wallet, hash, r.id],
    );
    await tx.query(
      "update affiliate_events set next_attempt_at=now() where fingerprint=$1 and processed_at is null and not dead_letter",
      [hash],
    );
    await log(tx, wallet, "referral_wallet_associated", {
      partnerId: r.partner_id,
      referralId: r.id,
    });
    return r.id;
  });
}

/** Registration is an acquisition observation, not verified referral credit. Reconstructible on later sign-in. */
export async function recordRegistration(
  db: Db,
  userId: string,
  cookie: string,
  now = Date.now(),
) {
  const touch = readKolCookie(cookie, now);
  if (!touch) return false;
  const rows = await db.query(
    `insert into affiliate_registrations(user_id,partner_id,campaign_id,link_id,registered_at,touch_at)
  select u.id,p.id,c.id,l.id,u.created_at,to_timestamp($3/1000.0) from beta_users u
   join kol_links l on l.id=$2 join kol_campaigns c on c.id=l.campaign_id join affiliate_partners p on p.creator_id=c.creator_id
  where u.id=$1 and u.erased_at is null and u.created_at>=to_timestamp($3/1000.0) and p.status='active' and l.active and c.status='active'
   and (c.starts_at is null or c.starts_at<=u.created_at) and (c.ends_at is null or c.ends_at>u.created_at)
  on conflict(user_id) do nothing returning user_id`,
    [userId, touch.linkId, touch.clickedAt],
  );
  return rows.length > 0;
}
