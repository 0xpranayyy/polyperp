import type { Db } from './db';

/**
 * Rewards schema. Idempotent — safe to run on every deploy.
 *
 * Points are stored as double precision and rounded to 0.01 in application
 * code (`roundPoints`); days are `YYYY-MM-DD` text in UTC so no driver or
 * server time zone can shift a fill onto the wrong day.
 */
export const REWARDS_SCHEMA = `
create table if not exists rewards_accounts (
  address text primary key,
  trading_account text,
  referral_code text not null unique,
  referred_by text references rewards_accounts(address) on delete set null,
  joined_at timestamptz not null default now(),
  lifetime_points double precision not null default 0,
  lifetime_volume_usd double precision not null default 0,
  current_streak integer not null default 0,
  best_streak integer not null default 0,
  last_active_day text,
  welcome_awarded boolean not null default false,
  ingest_window_start timestamptz,
  ingest_count integer not null default 0
);
create index if not exists rewards_accounts_referred_by on rewards_accounts(referred_by);
create index if not exists rewards_accounts_lifetime on rewards_accounts(lifetime_points desc);

create table if not exists rewards_fills (
  trade_id text not null,
  side text not null check (side in ('buy', 'sell')),
  address text not null references rewards_accounts(address) on delete cascade,
  instrument_id integer not null,
  asset_class text,
  price double precision not null,
  quantity double precision not null,
  notional_usd double precision not null,
  is_maker boolean not null,
  ts timestamptz not null,
  day text not null,
  points double precision not null,
  source text not null default 'self_reported',
  created_at timestamptz not null default now(),
  primary key (trade_id, side)
);
create index if not exists rewards_fills_address_day on rewards_fills(address, day);

create table if not exists rewards_ledger (
  id bigserial primary key,
  address text not null references rewards_accounts(address) on delete cascade,
  season text not null,
  kind text not null check (kind in ('volume', 'achievement', 'streak', 'quest', 'referral', 'welcome')),
  ref_id text not null unique,
  points double precision not null,
  label text,
  created_at timestamptz not null default now()
);
create index if not exists rewards_ledger_address on rewards_ledger(address, created_at desc);

create table if not exists rewards_season_totals (
  season text not null,
  address text not null references rewards_accounts(address) on delete cascade,
  points double precision not null default 0,
  primary key (season, address)
);
create index if not exists rewards_season_totals_rank on rewards_season_totals(season, points desc);

create table if not exists rewards_achievements (
  address text not null references rewards_accounts(address) on delete cascade,
  achievement_id text not null,
  unlocked_at timestamptz not null default now(),
  primary key (address, achievement_id)
);

-- Cross-device preferences (chart drawings, price alerts, indicators). Not tied
-- to a rewards account: any signed-in wallet may store its own.
-- Team dashboard: daily counters of server-side events (no addresses) and
-- an audit log of operator actions.
create table if not exists ops_events (
  day text not null,
  type text not null,
  count integer not null default 0,
  primary key (day, type)
);
create table if not exists admin_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  address text not null,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);

-- Email notifications: one address per wallet, verified before use.
create table if not exists email_subscriptions (
  address text primary key,
  email text not null,
  verified_at timestamptz,
  verify_token_hash text,
  verify_sent_at timestamptz,
  prefs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists email_subscriptions_email on email_subscriptions(email);
-- One row per notification sent, so the same event is never emailed twice.
create table if not exists email_sends (
  address text not null,
  ref text not null,
  sent_at timestamptz not null default now(),
  primary key (address, ref)
);

create table if not exists user_prefs (
  address text not null,
  key text not null,
  value jsonb not null,
  updated_at bigint not null,
  primary key (address, key)
);
`;

export async function ensureRewardsSchema(db: Db): Promise<void> {
  await db.exec(REWARDS_SCHEMA);
}
