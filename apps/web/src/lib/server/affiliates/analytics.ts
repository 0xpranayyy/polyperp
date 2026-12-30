import type { Db } from "../rewards/db";
import { RewardsError } from "./errors";

export interface ReportOptions {
  from: string;
  to: string;
  campaignId?: number;
  page?: number;
  search?: string;
  sort?: string;
}
export function dateRange(from: string | null, to: string | null) {
  const end = to ? new Date(to) : new Date();
  const start = from ? new Date(from) : new Date(end.getTime() - 30 * 86400000);
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    start >= end ||
    end.getTime() - start.getTime() > 366 * 86400000
  )
    throw new RewardsError("invalid_date_range_max_366_days", 400);
  return { from: start.toISOString(), to: end.toISOString() };
}
/** Monetary columns are cast to TEXT at the driver boundary (legacy Db parsers use Number). */
export async function report(
  db: Db,
  partnerId: number,
  options: ReportOptions,
) {
  const args = [
    partnerId,
    options.from,
    options.to,
    options.campaignId ?? null,
  ];
  const scope = `partner_id=$1 and ($4::bigint is null or campaign_id=$4) and occurred_at >= $2::timestamptz and occurred_at < $3::timestamptz`;
  const [partner] = await db.query(
    `select p.id,k.name,k.slug,p.kind,p.status,p.socials from affiliate_partners p join kol_creators k on k.id=p.creator_id where p.id=$1`,
    [partnerId],
  );
  if (!partner) throw new RewardsError("partner_not_found", 404);
  const lifetimeTotals = await db.query(
    `select d.kind,d.asset,sum(d.events)::text as events,sum(d.amount)::text as amount,
    sum(d.fee)::text as fees,sum(d.builder_fee)::text as builder_fees
    from affiliate_daily d join affiliate_eligible_referrals f on f.id=d.referral_id
    where d.partner_id=$1 and ($2::bigint is null or d.campaign_id=$2) group by d.kind,d.asset order by d.kind,d.asset`,
    [partnerId, options.campaignId ?? null],
  );
  const totals = await db.query(
    `select asset,kind,count(*)::text as events,count(distinct referral_id)::text as users,
    sum(amount)::text as amount,min(amount)::text as smallest,max(amount)::text as largest,avg(amount)::text as average,
    (percentile_disc(0.5) within group(order by amount))::text as median,sum(fee)::text as fees,sum(builder_fee)::text as builder_fees,
    coalesce(sum(amount) filter(where buy),0)::text as buy_volume,coalesce(sum(amount) filter(where not buy),0)::text as sell_volume,
    count(distinct order_id)::text as filled_orders,min(occurred_at) as first_at,max(occurred_at) as last_at
    from affiliate_eligible_activity where ${scope} group by asset,kind order by kind,asset`,
    args,
  );
  const [funnel] = await db.query(
    `select count(*)::text as lifetime_verified,
    count(*) filter(where registered_at >= $2::timestamptz and registered_at < $3::timestamptz)::text as new_verified,
    count(*) filter(where exists(select 1 from affiliate_eligible_activity a where a.referral_id=f.id and a.kind='fill' and a.occurred_at >= $2::timestamptz and a.occurred_at < $3::timestamptz))::text as active_traders,
    count(*) filter(where exists(select 1 from affiliate_eligible_activity a where a.referral_id=f.id and a.kind='deposit' and a.occurred_at >= $2::timestamptz and a.occurred_at < $3::timestamptz))::text as depositors,
    count(*) filter(where (select min(occurred_at) from affiliate_eligible_activity a where a.referral_id=f.id and a.kind='fill') >= $2::timestamptz
      and (select min(occurred_at) from affiliate_eligible_activity a where a.referral_id=f.id and a.kind='fill') < $3::timestamptz)::text as first_time_traders
    from affiliate_eligible_referrals f where partner_id=$1 and ($4::bigint is null or campaign_id=$4) and registered_at<$3::timestamptz`,
    args,
  );
  const daily = await db.query(
    `select (occurred_at at time zone 'UTC')::date::text as day,kind,asset,count(*)::text as events,sum(amount)::text as amount,sum(builder_fee)::text as builder_fees
    from affiliate_eligible_activity where ${scope} group by 1,kind,asset order by 1`,
    args,
  );
  const hours = await db.query(
    `select extract(hour from occurred_at at time zone 'UTC')::int as hour,count(*)::text as fills from affiliate_eligible_activity where ${scope} and kind='fill' group by 1 order by 1`,
    args,
  );
  const markets = await db.query(
    `select market,asset,count(*)::text as fills,sum(amount)::text as volume from affiliate_eligible_activity where ${scope} and kind='fill' group by 1,2 order by sum(amount) desc limit 20`,
    args,
  );
  const retention = await db.query(
    `select d.days,count(*) filter(where f.registered_at+make_interval(days=>d.days+1)<=least($3::timestamptz,now()))::text as mature,
    count(*) filter(where f.registered_at+make_interval(days=>d.days+1)<=least($3::timestamptz,now()) and exists(select 1 from affiliate_eligible_activity a where a.referral_id=f.id and a.kind='fill'
      and a.occurred_at>=date_trunc('day',f.registered_at at time zone 'UTC') at time zone 'UTC'+make_interval(days=>d.days)
      and a.occurred_at<date_trunc('day',f.registered_at at time zone 'UTC') at time zone 'UTC'+make_interval(days=>d.days+1)))::text as retained
    from affiliate_eligible_referrals f cross join (values(1),(7),(30),(90)) d(days) where f.partner_id=$1 and ($4::bigint is null or f.campaign_id=$4)
      and f.registered_at >= $2::timestamptz and f.registered_at < $3::timestamptz group by d.days order by d.days`,
    args,
  );
  const page = Math.max(1, Math.min(10000, Math.floor(options.page || 1)));
  const search = `%${(options.search ?? "").slice(0, 80).replace(/[\\%_]/g, "\\$&")}%`;
  const sort =
    options.sort === "volume"
      ? "coalesce(x.volume,0) desc,f.id desc"
      : options.sort === "oldest"
        ? "f.id asc"
        : "f.id desc";
  const referrals = await db.query(
    `select f.id,f.campaign_id,f.registered_at,coalesce((select decision from affiliate_referral_reviews where referral_id=f.id order by id desc limit 1),'eligible') as eligibility,
    coalesce(x.fills,0)::text as fills,coalesce(x.volume,0)::text as volume,x.first_trade,x.last_trade,coalesce(x.active_days,0)::text as active_days,
    count(*) over()::text as total from affiliate_referrals f left join lateral(select count(*) as fills,sum(amount) as volume,min(occurred_at) as first_trade,max(occurred_at) as last_trade,
      count(distinct (occurred_at at time zone 'UTC')::date) as active_days from affiliate_eligible_activity where referral_id=f.id and kind='fill' and asset='pUSD'
      and occurred_at>=$2::timestamptz and occurred_at<$3::timestamptz) x on true
    where f.partner_id=$1 and ($4::bigint is null or f.campaign_id=$4) and f.registered_at<$3::timestamptz and f.id::text ilike $5
    order by ${sort} limit 50 offset $6`,
    [...args, search, (page - 1) * 50],
  );
  const campaigns = await db.query(
    `select c.id,c.name,c.status,c.starts_at,c.ends_at,coalesce(json_agg(json_build_object('id',l.id,'code',l.code,'displayCode',coalesce(l.display_code,l.code),'label',l.label,'active',l.active)) filter(where l.id is not null),'[]') as links
    from kol_campaigns c join affiliate_partners p on p.creator_id=c.creator_id left join kol_links l on l.campaign_id=c.id where p.id=$1 group by c.id order by c.id desc limit 200`,
    [partnerId],
  );
  const targets = await targetProgress(
    db,
    partnerId,
    new Date(Math.min(Date.now(), Date.parse(options.to))).toISOString(),
  );
  const rewards = await db.query(
    `select r.id,r.rule_id,r.asset,r.amount::text,r.evidence,r.created_at,
    (select state from affiliate_reward_transitions where reward_id=r.id order by id desc limit 1) as state from affiliate_rewards r where partner_id=$1 order by id desc limit 200`,
    [partnerId],
  );
  const balances = await db.query(
    `select asset,state,sum(amount)::text as amount from (
    select r.asset,r.amount,(select state from affiliate_reward_transitions where reward_id=r.id order by id desc limit 1) as state
    from affiliate_rewards r where partner_id=$1) s group by asset,state order by asset,state`,
    [partnerId],
  );
  const payouts = await db.query(
    "select id,reward_id,asset,amount::text,reference,verification,at from affiliate_payouts where partner_id=$1 order by id desc limit 200",
    [partnerId],
  );
  const periods = await db.query(
    `select unit,date_trunc(unit,occurred_at at time zone 'UTC')::date::text as period,kind,asset,
    count(*)::text as events,sum(amount)::text as amount from affiliate_eligible_activity cross join (values('week'),('month')) periods(unit)
    where ${scope} group by unit,2,kind,asset order by unit,2`,
    args,
  );
  const quality = await db.query(
    `select a.asset,sum(a.amount)::text as volume,
    (sum(a.amount)/nullif((select count(*) from affiliate_eligible_referrals f where f.partner_id=$1 and ($4::bigint is null or f.campaign_id=$4) and registered_at<$3),0))::text as volume_per_referral,
    (sum(a.amount)/nullif(count(distinct a.referral_id),0))::text as volume_per_active_trader,
    sum(a.fee)::text as attributable_fees,sum(a.builder_fee)::text as attributable_builder_fees
    from affiliate_eligible_activity a where ${scope} and a.kind='fill' group by a.asset`,
    args,
  );
  const ingestion = await db.query<{
    configured: boolean;
    last_rest_sync_at: string | null;
    last_error: string | null;
  }>(
    "select configured,last_rest_sync_at,last_error from perps_builder_ingestion_state where singleton",
  );
  let receiptMetricsReady = Boolean(
    ingestion[0]?.configured &&
    !ingestion[0].last_error &&
    ingestion[0].last_rest_sync_at &&
    Date.now() - new Date(ingestion[0].last_rest_sync_at).getTime() < 600000,
  );
  const health = await db.query(
    "select source,last_success_at,last_error,coverage_start,coverage_end,updated_at from affiliate_source_health order by source",
  );
  const [queue] = await db.query(
    `select count(*) filter(where e.processed_at is null)::text as pending,count(*) filter(where e.dead_letter)::text as dead_letters
    from affiliate_events e join affiliate_user_wallets w on w.fingerprint=e.fingerprint join affiliate_referrals f on f.id=w.referral_id where f.partner_id=$1`,
    [partnerId],
  );
  const healthy = (source: string) =>
    health.some(
      (h) =>
        h.source === source &&
        !h.last_error &&
        h.last_success_at &&
        Date.now() - new Date(h.last_success_at as string).getTime() < 600000,
    );
  const [missingReceipts] = await db.query<{ missing: boolean }>(
    `select exists(select 1 from perps_builder_earnings b where not exists(select 1 from affiliate_events e where e.source='builder_receipts' and e.source_id=b.earning_id)) as missing`,
  );
  receiptMetricsReady =
    receiptMetricsReady &&
    healthy("worker") &&
    healthy("projection") &&
    healthy("builder_settlement") &&
    !missingReceipts.missing &&
    queue?.pending === "0";
  const evidence = await db.query(
    `select action,reason,count(*)::text as count from affiliate_evidence where partner_id=$1 and at>=$2 and at<$3 group by action,reason`,
    args.slice(0, 3),
  );
  const [clicks] = await db.query(
    `select coalesce(sum(d.clicks),0)::text as clicks from kol_link_click_daily d join kol_links l on l.id=d.link_id
    join kol_campaigns c on c.id=l.campaign_id join affiliate_partners p on p.creator_id=c.creator_id where p.id=$1 and ($4::bigint is null or c.id=$4)
    and d.day>=to_char($2::timestamptz at time zone 'UTC','YYYY-MM-DD') and d.day<to_char($3::timestamptz at time zone 'UTC','YYYY-MM-DD')`,
    args,
  );
  const [registrations] = await db.query(
    `select count(*)::text as registrations from affiliate_registrations where partner_id=$1
    and registered_at>=$2 and registered_at<$3 and ($4::bigint is null or campaign_id=$4)`,
    args,
  );
  const calendar = await db.query(
    `with days as (select generate_series(($2::timestamptz at time zone 'UTC')::date,
    (($3::timestamptz-interval '1 microsecond') at time zone 'UTC')::date,interval '1 day')::date as day)
    select d.day::text,count(a.event_id)::text as fills,coalesce(sum(a.amount),0)::text as volume
    from days d left join affiliate_eligible_activity a on (a.occurred_at at time zone 'UTC')::date=d.day and a.partner_id=$1
      and a.kind='fill' and a.asset='pUSD' and ($4::bigint is null or a.campaign_id=$4) and a.occurred_at >= $2 and a.occurred_at < $3
    group by d.day order by d.day`,
    args,
  );
  const [frequency] = await db.query(
    `select count(*) filter(where days>1)::text as repeat_traders,
    count(*) filter(where first_lifetime<$2::timestamptz)::text as returning_traders,
    avg(fills)::text as average_fills_per_active_trader from (
      select a.referral_id,count(*) as fills,count(distinct (a.occurred_at at time zone 'UTC')::date) as days,
      (select min(occurred_at) from affiliate_eligible_activity z where z.referral_id=a.referral_id and z.kind='fill') as first_lifetime
      from affiliate_eligible_activity a where ${scope} and a.kind='fill' group by a.referral_id) x`,
    args,
  );
  const [codeUsage] = await db.query(
    `select coalesce(sum(d.applications),0)::text as applications from affiliate_code_daily d join kol_links l on l.id=d.link_id
    join kol_campaigns c on c.id=l.campaign_id join affiliate_partners p on p.creator_id=c.creator_id where p.id=$1 and ($4::bigint is null or c.id=$4)
    and d.day>=($2::timestamptz at time zone 'UTC')::date and d.day<($3::timestamptz at time zone 'UTC')::date`,
    args,
  );
  const [visitors] = await db.query(
    `select count(distinct v.visitor)::text as unique_visitors from affiliate_visitors v join kol_links l on l.id=v.link_id
    join kol_campaigns c on c.id=l.campaign_id join affiliate_partners p on p.creator_id=c.creator_id where p.id=$1 and ($4::bigint is null or c.id=$4)
    and v.day>=($2::timestamptz at time zone 'UTC')::date and v.day<($3::timestamptz at time zone 'UTC')::date`,
    args,
  );
  return {
    partner,
    generatedAt: new Date().toISOString(),
    range: options,
    coverage: "builder_attributed_fills_only",
    financialCoverage: health.filter((h) =>
      String(h.source).startsWith("finance:"),
    ),
    totals,
    lifetimeTotals,
    periods,
    quality,
    receiptMetricsReady,
    lastReceiptSyncAt: ingestion[0]?.last_rest_sync_at ?? null,
    funnel,
    registrations,
    calendar,
    frequency,
    clicks,
    codeUsage,
    uniqueVisitors: visitors?.unique_visitors ?? "0",
    daily,
    hours,
    markets,
    retention,
    referrals,
    page,
    campaigns,
    targets,
    rewards,
    balances,
    payouts,
    health,
    queue,
    evidence,
  };
}

export async function targetProgress(db: Db, partnerId: number, asOf: string) {
  return db.query(
    `select t.id,t.campaign_id,t.metric,t.asset,t.target::text,t.budget::text,t.starts_at,t.ends_at,v.actual::text,
    case when v.actual is not null then (v.actual/t.target*100)::text end as achievement_percent,case when v.actual is not null then greatest(0,t.target-v.actual)::text end as remaining,
    (v.actual>=t.target) as completed,(now()>t.ends_at and v.actual<t.target) as overdue,
    case when t.budget>0 and x.active>0 then (t.budget/x.active)::text end as cost_per_active_trader,
    case when t.budget>0 then ((x.revenue-t.budget)/t.budget*100)::text end as roi_percent,
    case when least($2::timestamptz,t.ends_at)>t.starts_at then
      (v.actual * extract(epoch from t.ends_at-t.starts_at)/greatest(86400,extract(epoch from least($2::timestamptz,t.ends_at)-t.starts_at)))::text end as linear_forecast
    from affiliate_targets t cross join lateral (
      select case when t.metric='referrals' then (select count(*)::numeric from affiliate_eligible_referrals f where f.partner_id=t.partner_id
        and (t.campaign_id is null or f.campaign_id=t.campaign_id) and f.registered_at>=t.starts_at and f.registered_at<least(t.ends_at,$2::timestamptz))
      when t.metric='active_traders' then count(distinct a.referral_id) filter(where a.kind='fill')::numeric
      else coalesce(sum(a.amount) filter(where a.kind=case when t.metric='deposits' then 'deposit' else 'fill' end),0) end as actual,
      count(distinct a.referral_id) filter(where a.kind='fill') as active,coalesce(sum(a.builder_fee) filter(where a.kind='fill'),0) as revenue
      from affiliate_eligible_activity a where a.partner_id=t.partner_id and (t.campaign_id is null or a.campaign_id=t.campaign_id)
        and a.asset=t.asset and a.occurred_at>=t.starts_at and a.occurred_at<least(t.ends_at,$2::timestamptz)
    ) x cross join lateral (
      select case when t.metric <> 'deposits' or exists(select 1 from affiliate_source_health h where h.source like 'finance:%'
        and h.last_error is null and h.coverage_start<=t.starts_at and h.coverage_end>=least(t.ends_at,$2::timestamptz))
      then x.actual else null end as actual
    ) v where t.partner_id=$1 order by t.ends_at desc limit 200`,
    [partnerId, asOf],
  );
}

export async function referralDetail(
  db: Db,
  partnerId: number,
  referralId: number,
) {
  if (!Number.isSafeInteger(referralId) || referralId <= 0)
    throw new RewardsError("invalid_referral", 400);
  const [referral] = await db.query(
    "select id,campaign_id,registered_at,verified_at,coalesce((select decision from affiliate_referral_reviews where referral_id=f.id order by id desc limit 1),'eligible') as eligibility from affiliate_referrals f where id=$1 and partner_id=$2",
    [referralId, partnerId],
  );
  if (!referral) throw new RewardsError("referral_not_found", 404);
  const summary = await db.query(
    `select kind,asset,count(*)::text as events,sum(amount)::text as amount,min(amount)::text as smallest,max(amount)::text as largest,
  avg(amount)::text as average,(percentile_disc(0.5) within group(order by amount))::text as median,
  count(distinct order_id)::text as orders,count(distinct (occurred_at at time zone 'UTC')::date)::text as active_days,
  sum(fee)::text as fees,min(occurred_at) as first_at,max(occurred_at) as last_at from affiliate_activity where referral_id=$1 group by kind,asset`,
    [referralId],
  );
  const history = await db.query(
    "select event_id,kind,asset,amount::text,fee::text,market,buy,occurred_at from affiliate_activity where referral_id=$1 order by occurred_at desc,event_id desc limit 200",
    [referralId],
  );
  const days = await db.query(
    `select day::text,kind,asset,events::text,amount::text from affiliate_daily where referral_id=$1 order by day desc limit 366`,
    [referralId],
  );
  const [activity] = await db.query(
    `with active as (
    select distinct (occurred_at at time zone 'UTC')::date as day from affiliate_activity where referral_id=$1 and kind='fill'),
    anchors as (select day from active union select (registered_at at time zone 'UTC')::date-1 from affiliate_referrals where id=$1
      union select (now() at time zone 'UTC')::date+1), gaps as (select day-lag(day) over(order by day)-1 as inactive from anchors)
    select (select count(*)::text from active) as active_trading_days,
      coalesce(max(inactive),0)::text as longest_inactivity_streak,
      ((now() at time zone 'UTC')::date-coalesce((select max(day) from active),(select (registered_at at time zone 'UTC')::date from affiliate_referrals where id=$1)))::text as current_inactivity_days
    from gaps`,
    [referralId],
  );
  return { referral, summary, history, days, activity, historyLimit: 200 };
}
