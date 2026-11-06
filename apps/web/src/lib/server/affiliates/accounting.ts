import { reconcile, reconcileSettlement } from "./pipeline";
import type { Db } from "../rewards/db";
import { RewardsError } from "./errors";

/** All arithmetic stays NUMERIC in PostgreSQL. Never convert money through JS Number. */
export async function calculateRewards(db: Db) {
  return db.tx(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(78153103)");
    const shares =
      await tx.query(`insert into affiliate_rewards(partner_id,rule_id,source_key,asset,amount,evidence)
      select r.partner_id,r.id,'event:'||a.event_id,r.asset,trunc(a.builder_fee*r.rate_bps/10000,18),
        jsonb_build_object('eventId',a.event_id,'builderFee',a.builder_fee::text,'rateBps',r.rate_bps)
      from affiliate_rules r join affiliate_activity a on a.partner_id=r.partner_id and a.asset=r.asset
      where r.kind='revenue_share' and a.kind='fill' and a.builder_fee>0 and r.rate_bps>0 and trunc(a.builder_fee*r.rate_bps/10000,18)>0 and a.occurred_at>=r.starts_at and a.occurred_at<r.ends_at
        and (r.campaign_id is null or a.campaign_id=r.campaign_id)
        and coalesce((select decision from affiliate_referral_reviews where referral_id=a.referral_id order by id desc limit 1),'eligible')='eligible'
      on conflict(rule_id,source_key) do nothing returning id`);
    const milestones =
      await tx.query(`insert into affiliate_rewards(partner_id,rule_id,source_key,asset,amount,evidence)
      select r.partner_id,r.id,'milestone',r.asset,r.reward,jsonb_build_object('metric',r.kind,'threshold',r.threshold::text,'actual',x.actual::text)
      from affiliate_rules r cross join lateral (
        select case when r.kind='referrals' then (select count(*)::numeric from affiliate_referrals f
          where f.partner_id=r.partner_id and (r.campaign_id is null or f.campaign_id=r.campaign_id)
          and f.registered_at>=r.starts_at and f.registered_at<r.ends_at
          and coalesce((select decision from affiliate_referral_reviews where referral_id=f.id order by id desc limit 1),'eligible')='eligible')
        else (select coalesce(sum(a.amount),0) from affiliate_activity a where a.partner_id=r.partner_id and a.kind='fill' and a.asset=r.asset
          and (r.campaign_id is null or a.campaign_id=r.campaign_id) and a.occurred_at>=r.starts_at and a.occurred_at<r.ends_at
          and coalesce((select decision from affiliate_referral_reviews where referral_id=a.referral_id order by id desc limit 1),'eligible')='eligible') end as actual
      ) x where r.kind in ('referrals','volume','bonus') and now()>=r.starts_at and x.actual>=r.threshold
      on conflict(rule_id,source_key) do nothing returning id`);
    await tx.query(`insert into affiliate_reward_transitions(reward_id,state,actor,reason)
      select id,'pending','worker','calculated_from_verified_records' from affiliate_rewards r
      where not exists(select 1 from affiliate_reward_transitions t where t.reward_id=r.id)`);
    return shares.length + milestones.length;
  });
}
const allowed: Record<string, string[]> = {
  pending: ["eligible", "reversed"],
  eligible: ["approved", "reversed"],
  approved: ["paid", "reversed"],
  paid: ["reversed"],
  reversed: [],
};
export async function transitionReward(
  db: Db,
  actor: string,
  rewardId: number,
  state: string,
  reason: string,
  payoutReference?: string,
) {
  if (
    reason.trim().length < 5 ||
    reason.length > 500 ||
    !Object.hasOwn(allowed, state)
  )
    throw new RewardsError("invalid_reward_transition", 400);
  return db.tx(async (tx) => {
    const [r] = await tx.query<{ partner_id: number }>(
      "select partner_id from affiliate_rewards where id=$1 for update",
      [rewardId],
    );
    if (!r) throw new RewardsError("reward_not_found", 404);
    const [previous] = await tx.query<{ state: string }>(
      "select state from affiliate_reward_transitions where reward_id=$1 order by id desc limit 1",
      [rewardId],
    );
    if (!previous || !allowed[previous.state]?.includes(state))
      throw new RewardsError("invalid_reward_transition", 409);
    if (state === "eligible" || state === "approved" || state === "paid") {
      const projection = await reconcile(tx);
      const settlement = await reconcileSettlement(tx);
      const [unimported] = await tx.query(
        `select 1 from perps_builder_earnings b join affiliate_user_wallets w on w.fingerprint=b.trader_fingerprint
        join affiliate_referrals f on f.id=w.referral_id where f.partner_id=$1 and not exists(select 1 from affiliate_events e
          where e.source='builder_receipts' and e.source_id=b.earning_id and e.processed_at is not null) limit 1`,
        [r.partner_id],
      );
      if (!projection.clean || !settlement.ready || unimported)
        throw new RewardsError("reward_review_or_reconciliation_required", 409);
      const [health] =
        await tx.query(`select 1 from affiliate_source_health h join perps_builder_ingestion_state b on b.singleton
        where h.source='projection' and h.last_error is null and h.last_success_at>now()-interval '10 minutes'
        and b.configured and b.last_error is null and b.last_rest_sync_at>now()-interval '10 minutes'
        and b.as_of_sequence>=coalesce(b.latest_receipt_sequence,0)
        and exists(select 1 from affiliate_source_health s where s.source='builder_settlement' and s.last_error is null and s.last_success_at>now()-interval '10 minutes')`);
      const [unresolved] = await tx.query(
        "select 1 from affiliate_reviews where partner_id=$1 and state<>'dismissed' limit 1",
        [r.partner_id],
      );
      const [pending] = await tx.query(
        `select 1 from affiliate_events e join affiliate_user_wallets w on w.fingerprint=e.fingerprint join affiliate_referrals f on f.id=w.referral_id
        where f.partner_id=$1 and (e.dead_letter or e.last_error is not null or e.processed_at is null) limit 1`,
        [r.partner_id],
      );
      const [eligible] = await tx.query(
        `select 1 from affiliate_rewards reward join affiliate_rules rule on rule.id=reward.rule_id where reward.id=$1 and (
        (rule.kind='revenue_share' and exists(select 1 from affiliate_eligible_activity a where a.event_id=(reward.evidence->>'eventId')::bigint))
        or (rule.kind='referrals' and (select count(*) from affiliate_eligible_referrals f where f.partner_id=rule.partner_id
          and (rule.campaign_id is null or f.campaign_id=rule.campaign_id) and f.registered_at>=rule.starts_at and f.registered_at<rule.ends_at)>=rule.threshold)
        or (rule.kind in ('volume','bonus') and (select coalesce(sum(a.amount),0) from affiliate_eligible_activity a where a.partner_id=rule.partner_id and a.kind='fill' and a.asset=rule.asset
          and (rule.campaign_id is null or a.campaign_id=rule.campaign_id) and a.occurred_at>=rule.starts_at and a.occurred_at<rule.ends_at)>=rule.threshold)
      )`,
        [rewardId],
      );
      if (!health || unresolved || pending || !eligible)
        throw new RewardsError("reward_review_or_reconciliation_required", 409);
    }
    if (
      state === "paid" &&
      (!payoutReference ||
        payoutReference.length > 200 ||
        payoutReference.trim().length < 8)
    )
      throw new RewardsError("payout_reference_required", 400);
    if (state === "paid") {
      const [recipient] = await tx.query<{ address: string }>(
        `select address from affiliate_wallets where partner_id=$1 and verified_at is not null order by created_at,address limit 1`,
        [r.partner_id],
      );
      if (!recipient)
        throw new RewardsError("verified_payout_wallet_required", 409);
      await tx.query(
        `insert into affiliate_payouts(reward_id,partner_id,asset,amount,recipient,reference,recorded_by)
        select id,partner_id,asset,amount,$2,$3,$4 from affiliate_rewards where id=$1`,
        [rewardId, recipient.address, payoutReference, actor],
      );
    }
    await tx.query(
      `insert into affiliate_reward_transitions(reward_id,state,actor,reason,payout_reference) values($1,$2,$3,$4,$5)`,
      [
        rewardId,
        state,
        actor,
        reason.trim(),
        state === "paid" ? payoutReference : null,
      ],
    );
  });
}
