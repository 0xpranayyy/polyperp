import { NextResponse } from "next/server";
import { affiliateRoute } from "@/lib/server/affiliates/http";
import {
  dateRange,
  report,
  referralDetail,
} from "@/lib/server/affiliates/analytics";
import { operate } from "@/lib/server/affiliates/operations";
import { gateAdmin } from "@/lib/server/admin/auth";
import { rewardsDb } from "@/lib/server/rewards/postgres";
import { noStore, readJson } from "@/lib/server/rewards/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = affiliateRoute(async (req) => {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  const db = await rewardsDb(),
    q = req.nextUrl.searchParams,
    partnerId = Number(q.get("partnerId"));
  if (q.has("referralId") && partnerId)
    return NextResponse.json(
      await referralDetail(db, partnerId, Number(q.get("referralId"))),
      { headers: noStore },
    );
  const range = dateRange(q.get("from"), q.get("to"));
  const partners = await db.query(
    `select p.id,p.creator_id,p.kind,p.status,k.name,k.slug,
   (select count(*)::text from affiliate_eligible_referrals f where f.partner_id=p.id and f.registered_at >= $1 and f.registered_at < $2) as new_verified,
   (select count(distinct referral_id)::text from affiliate_eligible_activity a where a.partner_id=p.id and a.kind='fill' and a.occurred_at >= $1 and a.occurred_at < $2) as active_traders,
   (select coalesce(sum(amount),0)::text from affiliate_eligible_activity a where a.partner_id=p.id and a.kind='fill' and asset='pUSD' and a.occurred_at >= $1 and a.occurred_at < $2) as executed_volume_pusd,
   (select coalesce(sum(builder_fee),0)::text from affiliate_eligible_activity a where a.partner_id=p.id and a.kind='fill' and asset='pUSD' and a.occurred_at >= $1 and a.occurred_at < $2) as builder_fees_pusd
   from affiliate_partners p join kol_creators k on k.id=p.creator_id order by p.id desc limit 500`,
    [range.from, range.to],
  );
  const creators = await db.query(
    "select id,name,slug from kol_creators order by name limit 500",
  );
  if (!partnerId)
    return NextResponse.json({ partners, creators }, { headers: noStore });
  const data = await report(db, partnerId, {
    ...dateRange(q.get("from"), q.get("to")),
    campaignId: Number(q.get("campaignId")) || undefined,
    page: Number(q.get("page")) || 1,
    search: q.get("q") ?? "",
    sort: q.get("sort") ?? "",
  });
  const reviews = await db.query(
    "select * from affiliate_reviews where partner_id=$1 order by id desc limit 200",
    [partnerId],
  );
  const audit = await db.query(
    "select action,detail,at from affiliate_audit where detail->>'partnerId'=$1 order by id desc limit 100",
    [String(partnerId)],
  );
  const failures = await db.query(
    `select e.id,e.source,e.source_id,e.attempts,e.last_error,e.dead_letter,e.next_attempt_at from affiliate_events e
   join affiliate_user_wallets w on w.fingerprint=e.fingerprint join affiliate_referrals f on f.id=w.referral_id where f.partner_id=$1 and (e.last_error is not null or e.dead_letter) order by e.id limit 100`,
    [partnerId],
  );
  const rules = await db.query(
    "select id,kind,asset,rate_bps,threshold::text,reward::text,starts_at,ends_at from affiliate_rules where partner_id=$1 order by id desc limit 100",
    [partnerId],
  );
  const wallets = await db.query(
    "select address,verified_at from affiliate_wallets where partner_id=$1",
    [partnerId],
  );
  return NextResponse.json(
    { ...data, partners, creators, reviews, audit, failures, rules, wallets },
    { headers: noStore },
  );
});
export const POST = affiliateRoute(async (req) => {
  const gate = await gateAdmin(req, "operator");
  if (!gate.ok) return gate.response;
  return NextResponse.json(
    await operate(await rewardsDb(), gate.address, await readJson(req)),
    { headers: noStore },
  );
});
