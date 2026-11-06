import type { Db } from "../rewards/db";
import { RewardsError } from "./errors";
import { addressOf, log, onboard } from "./identity";
import { transitionReward } from "./accounting";

const id = (v: unknown) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0)
    throw new RewardsError("invalid_id", 400);
  return n;
};
const text = (v: unknown, max = 500) => {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw new RewardsError("invalid_text", 400);
  return v.trim();
};
const money = (v: unknown) => {
  if (typeof v !== "string" || !/^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/.test(v))
    throw new RewardsError("invalid_decimal", 400);
  return v;
};
const date = (v: unknown) => {
  const d = new Date(text(v, 40));
  if (!Number.isFinite(d.getTime()))
    throw new RewardsError("invalid_date", 400);
  return d.toISOString();
};
export async function operate(
  db: Db,
  actor: string,
  body: Record<string, unknown>,
) {
  return db.tx(async (tx) => {
    const action = text(body.action, 50);
    if (action === "onboard")
      return {
        id: await onboard(tx, actor, {
          creatorId: id(body.creatorId),
          wallet: text(body.wallet, 42),
          kind: text(body.kind, 20),
          socials: body.socials as Record<string, string> | undefined,
        }),
      };
    const partnerId = id(body.partnerId);
    const [partner] = await tx.query<{ creator_id: number }>(
      "select creator_id from affiliate_partners where id=$1 for update",
      [partnerId],
    );
    if (!partner) throw new RewardsError("partner_not_found", 404);
    if (action === "status") {
      const status = text(body.status, 20);
      if (!["pending", "active", "paused", "closed"].includes(status))
        throw new RewardsError("invalid_status", 400);
      if (status === "active") {
        const [w] = await tx.query(
          "select 1 from affiliate_wallets where partner_id=$1 and verified_at is not null",
          [partnerId],
        );
        if (!w) throw new RewardsError("verified_wallet_required", 409);
      }
      await tx.query("update affiliate_partners set status=$2 where id=$1", [
        partnerId,
        status,
      ]);
    } else if (action === "invite_wallet") {
      const wallet = addressOf(body.wallet);
      const [referred] = await tx.query(
        "select 1 from affiliate_referrals where address=$1",
        [wallet],
      );
      if (referred)
        throw new RewardsError("referred_wallet_cannot_be_partner", 409);
      await tx.query(
        "insert into affiliate_wallets(address,partner_id) values($1,$2)",
        [wallet, partnerId],
      );
    } else if (action === "target" || action === "rule") {
      const campaign = body.campaignId ? id(body.campaignId) : null;
      if (campaign) {
        const [c] = await tx.query(
          "select 1 from kol_campaigns where id=$1 and creator_id=$2",
          [campaign, partner.creator_id],
        );
        if (!c) throw new RewardsError("campaign_not_owned", 403);
      }
      const starts = date(body.startsAt),
        ends = date(body.endsAt);
      if (starts >= ends) throw new RewardsError("invalid_date_range", 400);
      const asset = text(body.asset, 24);
      if (action === "target") {
        const metric = text(body.metric, 30);
        if (
          !["referrals", "volume", "active_traders", "deposits"].includes(
            metric,
          )
        )
          throw new RewardsError("invalid_metric", 400);
        await tx.query(
          `insert into affiliate_targets(partner_id,campaign_id,metric,asset,target,budget,starts_at,ends_at) values($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            partnerId,
            campaign,
            metric,
            asset,
            money(body.target),
            body.budget == null ? null : money(body.budget),
            starts,
            ends,
          ],
        );
      } else {
        const kind = text(body.kind, 30);
        if (!["revenue_share", "referrals", "volume", "bonus"].includes(kind))
          throw new RewardsError("invalid_rule", 400);
        const rate = kind === "revenue_share" ? Number(body.rateBps) : null;
        if (
          rate !== null &&
          (!Number.isInteger(rate) || rate < 0 || rate > 10000)
        )
          throw new RewardsError("invalid_rate", 400);
        // Prevent overlapping shares from accidentally paying twice on the same receipt.
        if (kind === "revenue_share") {
          const [overlap] = await tx.query(
            `select 1 from affiliate_rules where partner_id=$1 and kind='revenue_share' and asset=$2
          and starts_at<$4 and ends_at>$3 and (campaign_id is null or $5::bigint is null or campaign_id=$5)`,
            [partnerId, asset, starts, ends, campaign],
          );
          if (overlap) throw new RewardsError("overlapping_revenue_share", 409);
        }
        await tx.query(
          `insert into affiliate_rules(partner_id,campaign_id,kind,asset,rate_bps,threshold,reward,starts_at,ends_at,created_by)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            partnerId,
            campaign,
            kind,
            asset,
            rate,
            kind === "revenue_share" ? null : money(body.threshold),
            kind === "revenue_share" ? null : money(body.reward),
            starts,
            ends,
            actor,
          ],
        );
      }
    } else if (action === "reward") {
      const rewardId = id(body.rewardId);
      const [owned] = await tx.query(
        "select 1 from affiliate_rewards where id=$1 and partner_id=$2",
        [rewardId, partnerId],
      );
      if (!owned) throw new RewardsError("reward_not_found", 404);
      await transitionReward(
        tx,
        actor,
        rewardId,
        text(body.state, 20),
        text(body.reason),
        typeof body.payoutReference === "string"
          ? body.payoutReference
          : undefined,
      );
    } else if (action === "review") {
      const state = text(body.state, 20);
      if (!["open", "dismissed", "confirmed"].includes(state))
        throw new RewardsError("invalid_review", 400);
      const reviewId = id(body.reviewId),
        reason = text(body.reason);
      if (reason.length < 5) throw new RewardsError("reason_required", 400);
      const changed = await tx.query(
        "update affiliate_reviews set state=$3 where id=$1 and partner_id=$2 returning id",
        [reviewId, partnerId, state],
      );
      if (!changed.length) throw new RewardsError("review_not_found", 404);
      await tx.query(
        "insert into affiliate_review_decisions(review_id,actor,state,reason) values($1,$2,$3,$4)",
        [reviewId, actor, state, reason],
      );
    } else if (action === "referral_review") {
      const referralId = id(body.referralId),
        decision = text(body.decision, 20),
        reason = text(body.reason);
      if (!["eligible", "excluded"].includes(decision) || reason.length < 5)
        throw new RewardsError("invalid_review", 400);
      const [owned] = await tx.query(
        "select 1 from affiliate_referrals where id=$1 and partner_id=$2",
        [referralId, partnerId],
      );
      if (!owned) throw new RewardsError("referral_not_found", 404);
      await tx.query(
        "insert into affiliate_referral_reviews(referral_id,decision,reason,actor) values($1,$2,$3,$4)",
        [referralId, decision, reason, actor],
      );
    } else if (action === "retry_event") {
      const changed = await tx.query(
        `update affiliate_events e set dead_letter=false,attempts=0,next_attempt_at=now(),last_error=null
        where id=$1 and processed_at is null and exists(select 1 from affiliate_referrals f where f.fingerprint=e.fingerprint and f.partner_id=$2) returning id`,
        [id(body.eventId), partnerId],
      );
      if (!changed.length) throw new RewardsError("event_not_found", 404);
    } else throw new RewardsError("unknown_action", 400);
    await log(tx, actor, action, { ...body, partnerId });
    return { ok: true };
  });
}
