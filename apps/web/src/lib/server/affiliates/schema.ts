import type { Db } from "../rewards/db";

/** Deliberately separate from request-time Rewards migrations. Operator applies explicitly. */
export const AFFILIATE_SCHEMA = `
create table if not exists affiliate_schema (version integer primary key, applied_at timestamptz not null default now());
create table if not exists affiliate_partners (
 id bigserial primary key, creator_id bigint not null unique references kol_creators(id),
 kind text not null check(kind in ('kol','affiliate','ambassador','community','bd')),
 status text not null default 'pending' check(status in ('pending','active','paused','closed')),
 socials jsonb not null default '{}', created_at timestamptz not null default now()
);
create table if not exists affiliate_wallets (
 address text primary key check(address ~ '^0x[0-9a-f]{40}$'),
 partner_id bigint not null references affiliate_partners(id), user_id uuid references beta_users(id), verified_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists affiliate_wallet_partner on affiliate_wallets(partner_id);
create table if not exists affiliate_challenges (
 nonce text primary key, address text not null, partner_id bigint not null references affiliate_partners(id),
 message text not null, purpose text not null default 'partner' check(purpose in ('partner','referral_wallet')), user_id uuid references beta_users(id), expires_at timestamptz not null, consumed_at timestamptz
);
create table if not exists affiliate_code_daily (
 link_id bigint not null references kol_links(id), day date not null, applications bigint not null default 0,
 primary key(link_id,day)
);
create table if not exists affiliate_visitors (
 link_id bigint not null references kol_links(id), visitor text not null, day date not null,
 primary key(link_id,visitor,day)
);
create index if not exists affiliate_visitors_day on affiliate_visitors(day,link_id);
create table if not exists affiliate_registrations (
 user_id uuid primary key references beta_users(id), partner_id bigint not null references affiliate_partners(id),
 campaign_id bigint not null references kol_campaigns(id), link_id bigint not null references kol_links(id),
 registered_at timestamptz not null, touch_at timestamptz not null, recorded_at timestamptz not null default now()
);
create index if not exists affiliate_registrations_partner on affiliate_registrations(partner_id,registered_at);
create table if not exists affiliate_referrals (
 id bigserial primary key, user_id uuid not null unique references beta_users(id),
 address text not null unique check(address ~ '^0x[0-9a-f]{40}$'),
 fingerprint text not null unique check(fingerprint ~ '^[0-9a-f]{64}$'),
 partner_id bigint not null references affiliate_partners(id),
 campaign_id bigint not null references kol_campaigns(id), link_id bigint not null references kol_links(id),
 registered_at timestamptz not null, touch_at timestamptz not null,
 verified_at timestamptz not null default now(), check(registered_at >= touch_at)
);
create table if not exists affiliate_user_wallets (
 address text primary key check(address ~ '^0x[0-9a-f]{40}$'), fingerprint text not null unique,
 referral_id bigint not null references affiliate_referrals(id), verified_at timestamptz not null default now()
);
create index if not exists affiliate_user_wallets_referral on affiliate_user_wallets(referral_id);
create index if not exists affiliate_referrals_partner on affiliate_referrals(partner_id,campaign_id,verified_at);
create table if not exists affiliate_evidence (
 id bigserial primary key, user_id text, address text, partner_id bigint references affiliate_partners(id),
 action text not null, reason text not null, detail jsonb not null default '{}', at timestamptz not null default now()
);
create index if not exists affiliate_evidence_partner on affiliate_evidence(partner_id,at desc);
create table if not exists affiliate_reviews (
 id bigserial primary key, partner_id bigint not null references affiliate_partners(id), referral_id bigint references affiliate_referrals(id),
 category text not null, evidence jsonb not null, state text not null default 'open' check(state in ('open','dismissed','confirmed')),
 dedupe_key text not null unique, created_at timestamptz not null default now()
);
create table if not exists affiliate_review_decisions (
 id bigserial primary key, review_id bigint not null references affiliate_reviews(id), actor text not null,
 state text not null check(state in ('open','dismissed','confirmed')), reason text not null, at timestamptz not null default now()
);
create table if not exists affiliate_referral_reviews (
 id bigserial primary key, referral_id bigint not null references affiliate_referrals(id),
 decision text not null check(decision in ('eligible','excluded')), reason text not null, actor text not null, at timestamptz not null default now()
);
create table if not exists affiliate_events (
 id bigserial primary key, source text not null, source_id text not null, fingerprint text not null,
 kind text not null check(kind in ('fill','deposit','withdrawal','order')),
 asset text not null check(length(asset) between 1 and 24), amount numeric(38,18) not null check(amount >= 0),
 fee numeric(38,18) not null default 0 check(fee >= 0), builder_fee numeric(38,18) not null default 0 check(builder_fee >= 0),
 order_id text, market text, buy boolean, occurred_at timestamptz not null, evidence jsonb not null,
 received_at timestamptz not null default now(), processed_at timestamptz,
 attempts integer not null default 0, next_attempt_at timestamptz not null default now(), last_error text,
 dead_letter boolean not null default false, unique(source,source_id)
);
create index if not exists affiliate_events_pending on affiliate_events(next_attempt_at,id) where processed_at is null and not dead_letter;
create index if not exists affiliate_events_wallet on affiliate_events(fingerprint,occurred_at);
create table if not exists affiliate_activity (
 event_id bigint primary key references affiliate_events(id), referral_id bigint not null references affiliate_referrals(id),
 partner_id bigint not null references affiliate_partners(id), campaign_id bigint not null references kol_campaigns(id),
 kind text not null, asset text not null, amount numeric(38,18) not null, fee numeric(38,18) not null,
 builder_fee numeric(38,18) not null, order_id text, market text, buy boolean, occurred_at timestamptz not null
);
create index if not exists affiliate_activity_partner on affiliate_activity(partner_id,campaign_id,occurred_at);
create index if not exists affiliate_activity_referral on affiliate_activity(referral_id,occurred_at);
create table if not exists affiliate_daily (
 partner_id bigint not null references affiliate_partners(id), campaign_id bigint not null references kol_campaigns(id),
 referral_id bigint not null references affiliate_referrals(id), day date not null, kind text not null, asset text not null,
 events bigint not null, amount numeric(38,18) not null, fee numeric(38,18) not null, builder_fee numeric(38,18) not null,
 primary key(referral_id,day,kind,asset)
);
create index if not exists affiliate_daily_partner on affiliate_daily(partner_id,campaign_id,day);
create table if not exists affiliate_checkpoints (source text primary key, cursor bigint not null default 0, updated_at timestamptz not null default now());
create table if not exists affiliate_source_health (
 source text primary key, last_success_at timestamptz, last_error text, coverage_start timestamptz, coverage_end timestamptz,
 updated_at timestamptz not null default now()
);
create table if not exists affiliate_targets (
 id bigserial primary key, partner_id bigint not null references affiliate_partners(id), campaign_id bigint references kol_campaigns(id),
 metric text not null check(metric in ('referrals','volume','active_traders','deposits')),
 asset text not null default 'pUSD', target numeric(38,18) not null check(target > 0),
 budget numeric(38,18) check(budget >= 0), starts_at timestamptz not null, ends_at timestamptz not null,
 created_at timestamptz not null default now(), check(ends_at > starts_at)
);
create index if not exists affiliate_referral_review_latest on affiliate_referral_reviews(referral_id,id desc);
create index if not exists affiliate_activity_partner_time on affiliate_activity(partner_id,occurred_at);
create index if not exists affiliate_referrals_registered on affiliate_referrals(partner_id,registered_at);
create index if not exists affiliate_receipts_wallet_time on perps_builder_earnings(trader_fingerprint,occurred_at);
create table if not exists affiliate_rules (
 id bigserial primary key, partner_id bigint not null references affiliate_partners(id), campaign_id bigint references kol_campaigns(id),
 kind text not null check(kind in ('revenue_share','referrals','volume','bonus')),
 asset text not null, rate_bps integer check(rate_bps between 0 and 10000),
 threshold numeric(38,18) check(threshold > 0), reward numeric(38,18) check(reward >= 0),
 starts_at timestamptz not null, ends_at timestamptz not null, created_by text not null,
 created_at timestamptz not null default now(), check(ends_at > starts_at),
 check((kind = 'revenue_share' and rate_bps is not null) or (kind <> 'revenue_share' and threshold is not null and reward is not null))
);
create table if not exists affiliate_rewards (
 id bigserial primary key, partner_id bigint not null references affiliate_partners(id), rule_id bigint not null references affiliate_rules(id),
 source_key text not null, asset text not null, amount numeric(38,18) not null check(amount >= 0),
 evidence jsonb not null, created_at timestamptz not null default now(), unique(rule_id,source_key)
);
create index if not exists affiliate_rewards_partner on affiliate_rewards(partner_id,id desc);
create table if not exists affiliate_payouts (
 id bigserial primary key, reward_id bigint not null unique references affiliate_rewards(id),
 partner_id bigint not null references affiliate_partners(id), asset text not null, amount numeric(38,18) not null,
 recipient text not null references affiliate_wallets(address), reference text not null unique, recorded_by text not null,
 verification text not null default 'operator_attested' check(verification='operator_attested'), at timestamptz not null default now()
);
create table if not exists affiliate_reward_transitions (
 id bigserial primary key, reward_id bigint not null references affiliate_rewards(id),
 state text not null check(state in ('pending','eligible','approved','paid','reversed')),
 actor text not null, reason text not null, payout_reference text unique,
 at timestamptz not null default now(), check((state = 'paid') = (payout_reference is not null))
);
create index if not exists affiliate_reward_state on affiliate_reward_transitions(reward_id,id desc);
create table if not exists affiliate_audit (
 id bigserial primary key, actor text not null, action text not null, detail jsonb not null, at timestamptz not null default now()
);
create or replace view affiliate_eligible_referrals as select f.* from affiliate_referrals f
 where coalesce((select decision from affiliate_referral_reviews where referral_id=f.id order by id desc limit 1),'eligible')='eligible';
create or replace view affiliate_eligible_activity as select a.* from affiliate_activity a join affiliate_eligible_referrals f on f.id=a.referral_id;
create or replace function affiliate_immutable() returns trigger language plpgsql as $$
 begin raise exception 'affiliate record is append-only' using errcode='P0001'; end $$;
`;
const IMMUTABLE = [
  "affiliate_referrals",
  "affiliate_registrations",
  "affiliate_user_wallets",
  "affiliate_evidence",
  "affiliate_events",
  "affiliate_activity",
  "affiliate_targets",
  "affiliate_rules",
  "affiliate_rewards",
  "affiliate_payouts",
  "affiliate_reward_transitions",
  "affiliate_review_decisions",
  "affiliate_referral_reviews",
  "affiliate_audit",
];

export async function migrateAffiliates(db: Db) {
  return db.tx(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(78153102)");
    await tx.exec(AFFILIATE_SCHEMA);
    // The inbox's retry/processing fields are mutable. Its source payload is immutable.
    await tx.exec(`create or replace function affiliate_event_payload_guard() returns trigger language plpgsql as $$
      begin
        if TG_OP <> 'UPDATE' then raise exception 'affiliate event cannot be removed'; end if;
        if (to_jsonb(NEW) - array['processed_at','attempts','next_attempt_at','last_error','dead_letter'])
          is distinct from (to_jsonb(OLD) - array['processed_at','attempts','next_attempt_at','last_error','dead_letter'])
        then raise exception 'affiliate event payload is immutable'; end if;
        return NEW;
      end $$;`);
    for (const table of IMMUTABLE) {
      await tx.exec(`drop trigger if exists immutable_row on ${table};
        create trigger immutable_row before update or delete on ${table} for each row execute function ${table === "affiliate_events" ? "affiliate_event_payload_guard" : "affiliate_immutable"}();
        drop trigger if exists immutable_truncate on ${table};
        create trigger immutable_truncate before truncate on ${table} for each statement execute function affiliate_immutable();`);
    }
    await tx.query(
      "insert into affiliate_schema(version) values(1) on conflict do nothing",
    );
  });
}
