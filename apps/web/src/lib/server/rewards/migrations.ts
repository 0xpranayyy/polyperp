import type { Db } from './db';
import { REWARDS_SCHEMA } from './schema';

/**
 * Versioned schema migrations. Each runs once, in its own transaction, in
 * version order, and is recorded in `schema_migrations`. An advisory lock
 * keeps two server instances from migrating at the same time.
 *
 * Never edit a migration that has shipped: add a new one. Postgres DDL is
 * transactional, so a failed migration leaves the database as it was.
 */
export interface Migration {
  version: number;
  name: string;
  sql: string;
  /** Tables this migration creates that may already appear in older logical backups. */
  restorePrerequisiteTables?: string[];
}

/** Postgres advisory lock key for migrations ("PXMIGRAT" as a number). */
const LOCK_KEY = 5_808_088_073;

/** Session flag that lets a transaction erase one account's rewards history (see `rewards/erasure.ts`). */
export const ERASURE_SETTING = 'rewards.allow_erasure';

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: REWARDS_SCHEMA,
  },
  {
    // Points are money-like: exact decimals, never binary floating point.
    version: 2,
    name: 'exact decimal points',
    sql: `
      alter table rewards_accounts alter column lifetime_points type numeric(20,2) using round(lifetime_points::numeric, 2);
      alter table rewards_fills alter column points type numeric(20,2) using round(points::numeric, 2);
      alter table rewards_ledger alter column points type numeric(20,2) using round(points::numeric, 2);
      alter table rewards_season_totals alter column points type numeric(20,2) using round(points::numeric, 2);
    `,
  },
  {
    // The ledger and fills are the record of every point ever awarded. They are
    // append-only: corrections are new 'adjustment' rows, and rows are deleted
    // only by an account erasure, which leaves an anonymous tombstone.
    version: 3,
    name: 'append-only ledger and erasure tombstones',
    sql: `
      alter table rewards_ledger drop constraint if exists rewards_ledger_kind_check;
      alter table rewards_ledger add constraint rewards_ledger_kind_check
        check (kind in ('volume', 'achievement', 'streak', 'quest', 'referral', 'welcome', 'adjustment'));

      -- No address: the record that an erasure happened, and how much it removed.
      create table if not exists rewards_erasures (
        id bigserial primary key,
        erased_at timestamptz not null default now(),
        reason text not null,
        lifetime_points numeric(20,2) not null,
        ledger_rows integer not null,
        fill_rows integer not null
      );

      create or replace function rewards_guard_history() returns trigger language plpgsql as $$
      begin
        if tg_op = 'UPDATE' then
          raise exception '% is append-only; record an adjustment instead', tg_table_name using errcode = 'P0001';
        end if;
        if coalesce(current_setting('${ERASURE_SETTING}', true), '') <> 'on' then
          raise exception '% rows can only be removed by an account erasure', tg_table_name using errcode = 'P0001';
        end if;
        return case when tg_op = 'DELETE' then old else null end;
      end $$;

      drop trigger if exists rewards_ledger_guard on rewards_ledger;
      create trigger rewards_ledger_guard before update or delete on rewards_ledger
        for each row execute function rewards_guard_history();
      drop trigger if exists rewards_ledger_guard_truncate on rewards_ledger;
      create trigger rewards_ledger_guard_truncate before truncate on rewards_ledger
        for each statement execute function rewards_guard_history();

      drop trigger if exists rewards_fills_guard on rewards_fills;
      create trigger rewards_fills_guard before update or delete on rewards_fills
        for each row execute function rewards_guard_history();
      drop trigger if exists rewards_fills_guard_truncate on rewards_fills;
      create trigger rewards_fills_guard_truncate before truncate on rewards_fills
        for each statement execute function rewards_guard_history();

      -- Accounts hold cached totals that are updated, but are only removed by an erasure.
      create or replace function rewards_guard_account_delete() returns trigger language plpgsql as $$
      begin
        if coalesce(current_setting('${ERASURE_SETTING}', true), '') <> 'on' then
          raise exception 'rewards accounts can only be removed by an account erasure' using errcode = 'P0001';
        end if;
        return case when tg_op = 'DELETE' then old else null end;
      end $$;
      drop trigger if exists rewards_accounts_guard on rewards_accounts;
      create trigger rewards_accounts_guard before delete on rewards_accounts
        for each row execute function rewards_guard_account_delete();
      drop trigger if exists rewards_accounts_guard_truncate on rewards_accounts;
      create trigger rewards_accounts_guard_truncate before truncate on rewards_accounts
        for each statement execute function rewards_guard_account_delete();

      -- The erasure log itself is append-only.
      create or replace function rewards_guard_erasures() returns trigger language plpgsql as $$
      begin
        raise exception 'rewards_erasures is append-only' using errcode = 'P0001';
      end $$;
      drop trigger if exists rewards_erasures_guard on rewards_erasures;
      create trigger rewards_erasures_guard before update or delete on rewards_erasures
        for each row execute function rewards_guard_erasures();
      drop trigger if exists rewards_erasures_guard_truncate on rewards_erasures;
      create trigger rewards_erasures_guard_truncate before truncate on rewards_erasures
        for each statement execute function rewards_guard_erasures();
    `,
  },
  {
    // What happens on PerpsX itself, reported by the app (counts and wallet
    // addresses only; no names, emails or IPs). Feeds the team dashboard.
    // `ref` makes a retried report a no-op. `verified` is true when the
    // reporting browser was signed in as that wallet.
    version: 4,
    name: 'activity events',
    sql: `
      create table if not exists activity_events (
        id bigserial primary key,
        at timestamptz not null default now(),
        day text not null,
        type text not null check (type in ('wallet_connected', 'order_placed', 'order_failed', 'order_filled', 'order_cancelled', 'position_closed', 'deposit', 'withdrawal')),
        address text check (address is null or address ~ '^0x[0-9a-f]{40}$'),
        verified boolean not null default false,
        ref text unique,
        market text,
        side text,
        notional_usd numeric(20,2) check (notional_usd is null or notional_usd >= 0),
        reason text
      );
      create index if not exists activity_events_at on activity_events(at desc);
      create index if not exists activity_events_type_at on activity_events(type, at desc);
      create index if not exists activity_events_address_at on activity_events(address, at desc);
      -- Anonymous page views counted per hour: no address, cookie or IP.
      create table if not exists page_views (
        hour timestamptz primary key,
        count integer not null default 0
      );
    `,
  },
  {
    // Team tools: restricted wallets, internal notes, and an append-only audit log.
    version: 5,
    name: 'wallet restrictions, notes and append-only audit',
    sql: `
      create table if not exists wallet_bans (
        address text primary key check (address ~ '^0x[0-9a-f]{40}$'),
        reason text not null,
        banned_by text not null,
        banned_at timestamptz not null default now()
      );
      create table if not exists wallet_notes (
        id bigserial primary key,
        address text not null check (address ~ '^0x[0-9a-f]{40}$'),
        author text not null,
        body text not null check (length(body) between 1 and 2000),
        at timestamptz not null default now()
      );
      create index if not exists wallet_notes_address on wallet_notes(address, at desc);
      create index if not exists admin_audit_target on admin_audit((detail->>'target'));

      create or replace function admin_audit_guard() returns trigger language plpgsql as $$
      begin
        raise exception 'admin_audit is append-only' using errcode = 'P0001';
      end $$;
      drop trigger if exists admin_audit_guard on admin_audit;
      create trigger admin_audit_guard before update or delete on admin_audit
        for each row execute function admin_audit_guard();
      drop trigger if exists admin_audit_guard_truncate on admin_audit;
      create trigger admin_audit_guard_truncate before truncate on admin_audit
        for each statement execute function admin_audit_guard();
    `,
  },
  {
    // Marketing campaigns to wallets that opted in to product email. Sends are
    // deduplicated through email_sends (ref 'mkt:<id>:<bucket>').
    version: 6,
    name: 'email campaigns',
    sql: `
      create table if not exists campaigns (
        id bigserial primary key,
        name text not null check (length(name) between 1 and 80),
        kind text not null check (kind in ('broadcast', 'automated')),
        segment text not null,
        content jsonb not null,
        enabled boolean not null default false,
        repeat_days integer check (repeat_days is null or repeat_days between 7 and 365),
        created_by text not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        last_run_at timestamptz,
        sent_total integer not null default 0,
        failed_total integer not null default 0
      );
      create index if not exists email_sends_sent_at on email_sends(address, sent_at desc);

      insert into campaigns (name, kind, segment, content, repeat_days, created_by)
      select * from (values
        ('Welcome: first trade tips', 'automated', 'never_traded',
         '{"title":"Your first trade on PerpsX","intro":"Your wallet is ready. Here is the quickest way to place a first trade with a small size.","items":[{"title":"Start small","body":"Pick BTC or ETH and use a size you are comfortable losing. Leverage multiplies losses as well as gains."},{"title":"Set a stop","body":"Add a stop loss in the order ticket so a bad move closes the position for you."},{"title":"Watch funding","body":"Longs and shorts exchange funding on a schedule that depends on the market. The Overview panel shows the current rate and the next payment."}],"ctaLabel":"Open the terminal","ctaUrl":"https://www.perpsxdex.xyz/trade/6"}'::jsonb,
         null::integer, 'system'),
        ('Congrats on your first fill', 'automated', 'first_fill_24h',
         '{"title":"Your first trade went through","intro":"Nice work. A few tools that help once you have a position open.","items":[{"title":"Price alerts","body":"Get an email when a market crosses a level you choose."},{"title":"Liquidation warnings","body":"With PerpsX open, we email you when a position gets close to liquidation."},{"title":"Trade journal","body":"Add notes and tags to closed trades in History to see what works."}],"ctaLabel":"Set an alert","ctaUrl":"https://www.perpsxdex.xyz/settings"}'::jsonb,
         null::integer, 'system'),
        ('Win-back: what is new', 'automated', 'inactive_7d',
         '{"title":"What is new on PerpsX","intro":"It has been a week. Here is what changed since you last traded.","items":[{"title":"New markets","body":"Stocks, indices and commodities trade next to crypto from one pUSD account."},{"title":"Faster terminal","body":"Scale and TWAP orders, depth chart and drawing tools."}],"ctaLabel":"See the markets","ctaUrl":"https://www.perpsxdex.xyz/markets"}'::jsonb,
         30, 'system')
      ) as seed(name, kind, segment, content, repeat_days, created_by)
      where not exists (select 1 from campaigns);
    `,
  },
  {
    // Public status page: daily check counts per component (enough for
    // 90-day uptime bars without keeping every sample), the latest result per
    // component, and incidents with their timeline of updates.
    version: 7,
    name: 'status page',
    sql: `
      create table if not exists status_daily (
        day date not null,
        component text not null check (component ~ '^[a-z0-9_-]{1,32}$'),
        ok integer not null default 0 check (ok >= 0),
        degraded integer not null default 0 check (degraded >= 0),
        down integer not null default 0 check (down >= 0),
        primary key (day, component)
      );
      create table if not exists status_latest (
        component text primary key check (component ~ '^[a-z0-9_-]{1,32}$'),
        status text not null check (status in ('ok', 'degraded', 'down')),
        latency_ms integer,
        detail text,
        checked_at timestamptz not null,
        since timestamptz not null
      );
      create table if not exists status_incidents (
        id bigserial primary key,
        title text not null check (length(title) between 3 and 140),
        impact text not null check (impact in ('minor', 'major', 'maintenance')),
        components text[] not null default '{}',
        status text not null check (status in ('investigating', 'identified', 'monitoring', 'resolved', 'scheduled')),
        created_by text not null,
        created_at timestamptz not null default now(),
        resolved_at timestamptz
      );
      create index if not exists status_incidents_created on status_incidents(created_at desc);
      create table if not exists status_incident_updates (
        id bigserial primary key,
        incident_id bigint not null references status_incidents(id),
        status text not null check (status in ('investigating', 'identified', 'monitoring', 'resolved', 'scheduled')),
        body text not null check (length(body) between 1 and 2000),
        author text not null,
        at timestamptz not null default now()
      );
      create index if not exists status_incident_updates_incident on status_incident_updates(incident_id, at);
    `,
  },
  {
    version: 8,
    name: 'KOL campaign attribution',
    sql: `
      create table if not exists kol_creators (
        id bigserial primary key,
        name text not null check (length(name) between 1 and 100),
        slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
        status text not null default 'active' check (status in ('active', 'paused')),
        created_by text not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists kol_creators_status_created on kol_creators(status, created_at desc);

      create table if not exists kol_campaigns (
        id bigserial primary key,
        creator_id bigint not null references kol_creators(id),
        name text not null check (length(name) between 1 and 100),
        platform text not null check (length(platform) between 1 and 40),
        status text not null default 'active' check (status in ('active', 'paused', 'ended')),
        starts_at timestamptz,
        ends_at timestamptz,
        created_by text not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        check (ends_at is null or starts_at is null or ends_at > starts_at)
      );
      create index if not exists kol_campaigns_creator_created on kol_campaigns(creator_id, created_at desc);
      create index if not exists kol_campaigns_status_dates on kol_campaigns(status, starts_at, ends_at);

      create table if not exists kol_links (
        id bigserial primary key,
        campaign_id bigint not null references kol_campaigns(id),
        code text not null unique check (code ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
        label text not null check (length(label) between 1 and 80),
        platform text not null check (length(platform) between 1 and 40),
        destination_path text not null default '/' check (destination_path like '/%' and destination_path not like '//%' and destination_path !~ '[[:space:]]'),
        active boolean not null default true,
        created_by text not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists kol_links_campaign_created on kol_links(campaign_id, created_at desc);

      -- Clicks are aggregated by UTC day and link; no IP, user agent or raw click identifier is retained.
      create table if not exists kol_link_click_daily (
        day text not null check (day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
        link_id bigint not null references kol_links(id),
        clicks integer not null default 0 check (clicks >= 0),
        primary key (day, link_id)
      );
      create index if not exists kol_link_click_daily_link_day on kol_link_click_daily(link_id, day desc);

      -- First-touch attribution is separate from user-to-user Rewards referrals and awards no points.
      create table if not exists kol_attributions (
        address text primary key check (address ~ '^0x[0-9a-f]{40}$'),
        creator_id bigint not null references kol_creators(id),
        campaign_id bigint not null references kol_campaigns(id),
        link_id bigint not null references kol_links(id),
        first_click_at timestamptz not null,
        attributed_at timestamptz not null default now(),
        created_at timestamptz not null default now()
      );
      create index if not exists kol_attributions_campaign_created on kol_attributions(campaign_id, created_at desc);
      create index if not exists kol_attributions_creator_created on kol_attributions(creator_id, created_at desc);
      create index if not exists kol_attributions_link_created on kol_attributions(link_id, created_at desc);
    `,
  },
  {
    version: 9,
    name: 'Perps builder receipt analytics',
    sql: `
      -- Polymarket receipts are the source of truth for attributed fills and
      -- builder fees. Store a keyed trader fingerprint rather than raw wallets.
      create table if not exists perps_builder_earnings (
        earning_id text primary key,
        trade_id text not null,
        order_id text not null,
        client_order_id text,
        instrument_id integer not null,
        trader_fingerprint text not null check (trader_fingerprint ~ '^[0-9a-f]{64}$'),
        buy boolean not null,
        liquidity_side text not null check (liquidity_side in ('maker', 'taker')),
        notional numeric(38,18) not null check (notional >= 0),
        builder_fee numeric(38,18) not null check (builder_fee >= 0),
        fee numeric(38,18) not null check (fee >= 0),
        total_fee numeric(38,18) not null check (total_fee >= 0),
        fee_rate numeric(20,12) not null check (fee_rate >= 0),
        fee_asset text not null,
        price numeric(38,18) not null check (price >= 0),
        quantity numeric(38,18) not null check (quantity >= 0),
        sequence bigint not null check (sequence >= 0),
        occurred_at timestamptz not null,
        received_at timestamptz not null default now()
      );
      create index if not exists perps_builder_earnings_at on perps_builder_earnings(occurred_at desc);
      create index if not exists perps_builder_earnings_sequence on perps_builder_earnings(sequence desc);
      create index if not exists perps_builder_earnings_instrument_at on perps_builder_earnings(instrument_id, occurred_at desc);

      create table if not exists perps_builder_ingestion_state (
        singleton boolean primary key default true check (singleton),
        builder_address text,
        configured boolean not null default false,
        ws_connected boolean not null default false,
        last_ws_message_at timestamptz,
        last_rest_sync_at timestamptz,
        last_deep_reconcile_at timestamptz,
        as_of_sequence bigint,
        latest_receipt_sequence bigint,
        latest_receipt_at timestamptz,
        settled_summary jsonb,
        settled_summary_start timestamptz,
        settled_summary_end timestamptz,
        settled_summary_synced_at timestamptz,
        settled_summary_as_of_sequence bigint,
        last_error text,
        updated_at timestamptz not null default now()
      );
      insert into perps_builder_ingestion_state(singleton) values (true) on conflict (singleton) do nothing;
    `,
  },
  {
    version: 10,
    name: 'invite-only beta access',
    sql: `
      create table if not exists beta_users (
        id uuid primary key,
        privy_subject text not null unique,
        created_at timestamptz not null default now(),
        last_seen_at timestamptz not null default now()
      );
      create table if not exists beta_entitlements (
        user_id uuid primary key references beta_users(id) on delete restrict,
        status text not null check (status in ('active', 'revoked')),
        source text not null check (source in ('invite', 'referral', 'operator')),
        granted_at timestamptz not null default now(),
        granted_by text,
        revoked_at timestamptz,
        revoked_by text,
        revoked_reason text,
        check ((status = 'active' and revoked_at is null) or status = 'revoked')
      );
      create table if not exists beta_invite_codes (
        id bigserial primary key,
        code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
        code_ciphertext text,
        kind text not null check (kind in ('admin', 'referral')),
        owner_user_id uuid references beta_users(id) on delete restrict,
        max_redemptions integer not null check (max_redemptions > 0),
        redeemed_count integer not null default 0 check (redeemed_count >= 0),
        expires_at timestamptz,
        disabled_at timestamptz,
        created_by text,
        created_at timestamptz not null default now(),
        check ((kind = 'referral' and owner_user_id is not null and code_ciphertext is not null and expires_at is null)
            or (kind = 'admin' and owner_user_id is null and code_ciphertext is null))
      );
      create index if not exists beta_invite_codes_owner on beta_invite_codes(owner_user_id) where owner_user_id is not null;
      create table if not exists beta_referral_allowances (
        user_id uuid primary key references beta_users(id) on delete restrict,
        allowance integer not null default 0 check (allowance >= 0),
        used integer not null default 0 check (used >= 0 and used <= allowance),
        updated_by text not null,
        updated_at timestamptz not null default now()
      );
      create table if not exists beta_redemptions (
        user_id uuid primary key references beta_users(id) on delete restrict,
        invite_id bigint not null references beta_invite_codes(id) on delete restrict,
        referred_by_user_id uuid references beta_users(id) on delete restrict,
        redeemed_at timestamptz not null default now(),
        check (referred_by_user_id is null or referred_by_user_id <> user_id)
      );
      create index if not exists beta_redemptions_invite on beta_redemptions(invite_id, redeemed_at desc);
      create table if not exists beta_launch_mode (
        singleton boolean primary key default true check (singleton),
        mode text not null check (mode in ('INVITE_ONLY', 'PUBLIC')),
        updated_by text,
        updated_at timestamptz not null default now()
      );
      insert into beta_launch_mode(singleton, mode) values (true, 'INVITE_ONLY') on conflict (singleton) do nothing;
    `,
  },
  {
    version: 11,
    name: 'beta account export and privacy erasure',
    sql: `
      -- Preserve a pseudonymous audit row while removing the Privy identity.
      -- A null subject is never accepted as a signed-in user.
      alter table beta_users alter column privy_subject drop not null;
      alter table beta_users add column if not exists erased_at timestamptz;

      -- Erased referral codes remain as non-redeemable history for existing
      -- receipts, but their owner, recoverable code and lookup hash are removed.
      alter table beta_invite_codes drop constraint if exists beta_invite_codes_check;
      alter table beta_invite_codes add constraint beta_invite_codes_owner_shape check (
        (kind = 'referral' and owner_user_id is not null and code_ciphertext is not null and expires_at is null)
        or (kind = 'referral' and owner_user_id is null and code_ciphertext is null and disabled_at is not null)
        or (kind = 'admin' and owner_user_id is null and code_ciphertext is null)
      );
    `,
  },
  {
    version: 12,
    name: 'single-use beta referrals and KOL invite batches',
    sql: `
      create table if not exists kol_invite_batches (
        id bigserial primary key,
        campaign_id bigint not null references kol_campaigns(id) on delete restrict,
        link_id bigint references kol_links(id) on delete restrict,
        created_by text not null,
        audit_reason text not null,
        expires_at timestamptz,
        created_at timestamptz not null default now()
      );
      alter table beta_invite_codes add column if not exists kol_batch_id bigint references kol_invite_batches(id) on delete restrict;
      create index if not exists beta_invite_codes_kol_batch on beta_invite_codes(kol_batch_id) where kol_batch_id is not null;
      create index if not exists kol_invite_batches_campaign on kol_invite_batches(campaign_id, created_at desc);
      -- Existing explicit allowances and redemptions are kept as-is. New
      -- admissions receive the default allowance in the service transaction.
      insert into beta_referral_allowances (user_id, allowance, used, updated_by)
        select e.user_id, 3, 0, 'system:beta-default' from beta_entitlements e
        join beta_users u on u.id = e.user_id
        where e.status = 'active' and u.erased_at is null
        on conflict (user_id) do nothing;
    `,
  },
  {
    version: 13,
    name: 'activity provenance, event identities and anonymous retention aggregates',
    sql: `
      alter table activity_events drop constraint if exists activity_events_type_check;
      alter table activity_events add constraint activity_events_type_check check (type in (
        'wallet_connected','session_opened','session_renewed','session_failed',
        'invite_created','invite_redeemed','access_granted','access_revoked','rewards_joined',
        'order_placed','order_failed','order_filled','order_cancelled',
        'position_opened','position_updated','position_closed',
        'deposit_started','deposit','deposit_failed','withdrawal_started','withdrawal','withdrawal_failed',
        'reward_earned','referral_joined','integration_health'
      ));
      alter table activity_events add column if not exists source text not null default 'browser_reported'
        check (source in ('browser_reported','app_server'));
      alter table activity_events add column if not exists identity_kind text not null default 'anonymous'
        check (identity_kind in ('anonymous','wallet_claimed','wallet_matched'));
      alter table activity_events add column if not exists event_id text;
      alter table activity_events add column if not exists received_at timestamptz not null default now();
      update activity_events set identity_kind = case when address is null then 'anonymous' when verified then 'wallet_matched' else 'wallet_claimed' end;
      update activity_events set event_id = 'legacy:' || id::text where event_id is null;
      alter table activity_events alter column event_id set not null;
      create unique index if not exists activity_events_event_id on activity_events(event_id);
      create index if not exists activity_events_source_at on activity_events(source, at desc);
      create index if not exists activity_events_retention on activity_events(at) where address is not null;

      -- Only coarse, non-wallet-linked dimensions survive the 12-month raw-event window.
      create table if not exists activity_aggregate_daily (
        day date not null,
        source text not null check (source in ('browser_reported','app_server','polymarket_receipt')),
        type text not null,
        dimension_key text not null,
        market text,
        side text,
        event_count bigint not null check (event_count >= 0),
        notional_usd numeric(38,2) not null check (notional_usd >= 0),
        updated_at timestamptz not null default now(),
        primary key (day, source, type, dimension_key)
      );
      create index if not exists activity_aggregate_daily_day on activity_aggregate_daily(day desc);
      create table if not exists activity_retention_state (
        singleton boolean primary key default true check (singleton),
        last_run_at timestamptz,
        last_deleted integer not null default 0 check (last_deleted >= 0)
      );
      insert into activity_retention_state (singleton) values (true) on conflict (singleton) do nothing;
    `,
  },
  {
    version: 14,
    name: 'sitewide announcements',
    sql: `
      create table if not exists site_announcements (
        id bigserial primary key,
        message text not null check (length(message) between 1 and 500),
        tone text not null check (tone in ('info','promo','maintenance','warning')),
        cta_label text check (cta_label is null or length(cta_label) between 1 and 40),
        cta_url text check (cta_url is null or length(cta_url) between 1 and 2048),
        starts_at timestamptz not null,
        ends_at timestamptz,
        state text not null check (state in ('draft','scheduled','published','disabled')),
        created_by text not null,
        created_at timestamptz not null default now(),
        updated_by text not null,
        updated_at timestamptz not null default now(),
        check (ends_at is null or ends_at > starts_at),
        check ((cta_label is null) = (cta_url is null))
      );
      create index if not exists site_announcements_window on site_announcements(starts_at, ends_at)
        where state in ('scheduled','published');
      create table if not exists site_announcement_audit (
        id bigserial primary key,
        announcement_id bigint not null references site_announcements(id) on delete restrict,
        actor text not null,
        action text not null check (action in ('created','edited','published','scheduled','unpublished')),
        detail jsonb not null default '{}'::jsonb,
        at timestamptz not null default now()
      );
      create index if not exists site_announcement_audit_announcement on site_announcement_audit(announcement_id, at desc);
      create or replace function site_announcement_audit_guard() returns trigger language plpgsql as $$
      begin raise exception 'site_announcement_audit is append-only' using errcode = 'P0001'; end $$;
      drop trigger if exists site_announcement_audit_guard on site_announcement_audit;
      create trigger site_announcement_audit_guard before update or delete on site_announcement_audit
        for each row execute function site_announcement_audit_guard();
      drop trigger if exists site_announcement_audit_guard_truncate on site_announcement_audit;
      create trigger site_announcement_audit_guard_truncate before truncate on site_announcement_audit
        for each statement execute function site_announcement_audit_guard();
    `,
  },
  {
    version: 15,
    name: 'blog publishing studio',
    sql: `
      create table if not exists blog_posts (
        id bigserial primary key,
        slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and length(slug) <= 120),
        title text not null check (length(title) between 1 and 140),
        summary text not null check (length(summary) between 1 and 400),
        category text not null check (category in ('product-updates','engineering','guides','company')),
        content jsonb not null,
        cover_image text,
        cover_alt text not null default '',
        author text not null default 'PerpsX Team' check (length(author) between 1 and 80),
        seo_title text check (seo_title is null or length(seo_title) <= 70),
        seo_description text check (seo_description is null or length(seo_description) <= 170),
        status text not null check (status in ('draft','scheduled','published')),
        published_at timestamptz,
        created_by text not null,
        created_at timestamptz not null default now(),
        updated_by text not null,
        updated_at timestamptz not null default now(),
        check ((status = 'scheduled' and published_at is not null) or status <> 'scheduled')
      );
      create index if not exists blog_posts_publication on blog_posts(status, published_at desc);
      create index if not exists blog_posts_category_publication on blog_posts(category, published_at desc);
      create or replace function blog_posts_guard_delete() returns trigger language plpgsql as $$
      begin raise exception 'blog posts are retained; unpublish instead of deleting' using errcode = 'P0001'; end $$;
      drop trigger if exists blog_posts_guard_delete on blog_posts;
      create trigger blog_posts_guard_delete before delete on blog_posts
        for each row execute function blog_posts_guard_delete();
      drop trigger if exists blog_posts_guard_delete_truncate on blog_posts;
      create trigger blog_posts_guard_delete_truncate before truncate on blog_posts
        for each statement execute function blog_posts_guard_delete();
      create table if not exists blog_post_history (
        id bigserial primary key,
        post_id bigint not null references blog_posts(id) on delete restrict,
        actor text not null,
        action text not null check (action in ('created','saved','scheduled','published','unpublished')),
        snapshot jsonb not null,
        at timestamptz not null default now()
      );
      create index if not exists blog_post_history_post on blog_post_history(post_id, at desc);
      create or replace function blog_post_history_guard() returns trigger language plpgsql as $$
      begin raise exception 'blog_post_history is append-only' using errcode = 'P0001'; end $$;
      drop trigger if exists blog_post_history_guard on blog_post_history;
      create trigger blog_post_history_guard before update or delete on blog_post_history
        for each row execute function blog_post_history_guard();
      drop trigger if exists blog_post_history_guard_truncate on blog_post_history;
      create trigger blog_post_history_guard_truncate before truncate on blog_post_history
        for each statement execute function blog_post_history_guard();
    `,
  },
  {
    // Version 16 was already consumed in an earlier production build for the
    // builder analytics schema. Keep the stable app-side attribution key at 17
    // so databases with that legacy ledger entry still receive this migration.
    version: 17,
    name: 'stable KOL attribution identifiers',
    sql: `
      -- Stable cross-database key. Wallet addresses stay only in the app database;
      -- the builder analytics database stores this identifier plus a worker HMAC.
      alter table kol_attributions add column if not exists attribution_id uuid;
      update kol_attributions set attribution_id = gen_random_uuid() where attribution_id is null;
      alter table kol_attributions alter column attribution_id set default gen_random_uuid();
      alter table kol_attributions alter column attribution_id set not null;
      create unique index if not exists kol_attributions_attribution_id_unique on kol_attributions(attribution_id);
      create index if not exists kol_attributions_campaign_attribution on kol_attributions(campaign_id, attributed_at, attribution_id);
    `,
  },
  {
    version: 18,
    name: 'KOL authenticated account registrations',
    sql: `
      -- A first-touch registration is keyed to the authenticated PerpsX account,
      -- not a wallet address. This is an additive funnel metric; no historical
      -- account rows are backfilled or reassigned.
      create table if not exists kol_registrations (
        user_id uuid primary key references beta_users(id) on delete restrict,
        creator_id bigint not null references kol_creators(id) on delete restrict,
        campaign_id bigint not null references kol_campaigns(id) on delete restrict,
        link_id bigint not null references kol_links(id) on delete restrict,
        first_click_at timestamptz not null,
        registered_at timestamptz not null
      );
      create index if not exists kol_registrations_campaign_registered on kol_registrations(campaign_id, registered_at desc);
      create index if not exists kol_registrations_creator_registered on kol_registrations(creator_id, registered_at desc);
      create index if not exists kol_registrations_link_registered on kol_registrations(link_id, registered_at desc);
    `,
  },
  {
    version: 19,
    name: 'record KOL link beta admissions',
    sql: `
      -- Link-based admissions were previously indistinguishable from other
      -- invite entitlements in beta_entitlements. Record only new grants from
      -- this point forward; do not infer or rewrite historical admissions.
      alter table kol_registrations add column if not exists beta_admitted_at timestamptz;
      create index if not exists kol_registrations_beta_admitted_campaign
        on kol_registrations(campaign_id, beta_admitted_at desc) where beta_admitted_at is not null;
      create index if not exists kol_registrations_beta_admitted_link
        on kol_registrations(link_id, beta_admitted_at desc) where beta_admitted_at is not null;
    `,
  },
  {
    version: 20,
    name: 'builder analytics KOL attribution fingerprints',
    restorePrerequisiteTables: ['kol_builder_attribution_fingerprints'],
    sql: `
      -- This receipt mapping is maintained by the separate builder analytics
      -- worker. Keep its exact schema in the app migrations too so logical
      -- restores can recreate the relation before loading its backed-up rows.
      create table if not exists kol_builder_attribution_fingerprints (
        attribution_id uuid primary key,
        creator_id bigint not null,
        campaign_id bigint not null,
        link_id bigint not null,
        attributed_at timestamptz not null,
        trader_fingerprint text not null unique check (trader_fingerprint ~ '^[0-9a-f]{64}$'),
        synced_at timestamptz not null default now()
      );
      create index if not exists kol_builder_attribution_campaign_at
        on kol_builder_attribution_fingerprints(campaign_id, attributed_at);
      create index if not exists kol_builder_attribution_creator_at
        on kol_builder_attribution_fingerprints(creator_id, attributed_at);
      create index if not exists kol_builder_attribution_link_at
        on kol_builder_attribution_fingerprints(link_id, attributed_at);
    `,
  },
  {
    version: 21,
    name: 'key reward fills by verified receipt',
    sql: `
      select set_config('${ERASURE_SETTING}', 'on', true);
      alter table rewards_fills add column if not exists receipt_id text;
      update rewards_fills set receipt_id = trade_id || ':' || side where receipt_id is null;
      alter table rewards_fills alter column receipt_id set default '';
      alter table rewards_fills alter column receipt_id set not null;
      alter table rewards_fills drop constraint if exists rewards_fills_pkey;
      alter table rewards_fills add constraint rewards_fills_pkey primary key (receipt_id);
      create index if not exists rewards_fills_trade_side on rewards_fills(trade_id, side);
      create or replace function rewards_fill_receipt_id_default() returns trigger language plpgsql as $$
      begin
        if new.receipt_id = '' then new.receipt_id := new.trade_id || ':' || new.side; end if;
        return new;
      end $$;
      drop trigger if exists rewards_fill_receipt_id_default on rewards_fills;
      create trigger rewards_fill_receipt_id_default before insert on rewards_fills
        for each row execute function rewards_fill_receipt_id_default();
    `,
  },
  {
    version: 22,
    name: 'cross-device PerpsX session recovery registry',
    restorePrerequisiteTables: ['perpsx_trading_sessions'],
    sql: `
      -- Only public proxy identifiers are stored. Session secrets and wallet
      -- signatures remain in the user's browser and are never sent here.
      create table if not exists perpsx_trading_sessions (
        user_id uuid not null references beta_users(id) on delete cascade,
        account_wallet text not null check (account_wallet ~ '^0x[0-9a-f]{40}$'),
        proxy text not null check (proxy ~ '^0x[0-9a-f]{40}$'),
        label text not null check (label = 'polyperp-web'),
        expires_at timestamptz not null,
        revoked_at timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        primary key (user_id, account_wallet, proxy)
      );
      create index if not exists perpsx_trading_sessions_account_active
        on perpsx_trading_sessions(user_id, account_wallet, expires_at desc)
        where revoked_at is null;
    `,
  },
  {
    version: 23,
    name: 'account-scoped funding operation journal',
    restorePrerequisiteTables: ['funding_operations'],
    sql: `
      create table if not exists funding_operations (
        owner_user_id uuid not null references beta_users(id) on delete cascade,
        operation_id text not null check (length(operation_id) between 1 and 80),
        polymarket_wallet text not null check (polymarket_wallet ~ '^0x[0-9a-f]{40}$'),
        kind text not null check (kind in ('deposit', 'withdraw')),
        source_chain_id text,
        destination_chain_id text,
        source_asset_address text,
        destination_asset_address text,
        source_amount_base text,
        requested_amount text,
        provider_reference text,
        transaction_hash text,
        lifecycle_status text not null,
        reconciliation_status text not null check (reconciliation_status in ('browser_reported', 'needs_check')),
        fees jsonb not null default '{}'::jsonb,
        failure jsonb,
        operation jsonb not null,
        client_updated_at bigint not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        primary key (owner_user_id, operation_id)
      );
      create index if not exists funding_operations_owner_updated
        on funding_operations(owner_user_id, updated_at desc);
      create index if not exists funding_operations_wallet_status
        on funding_operations(polymarket_wallet, lifecycle_status);
    `,
  },
  {
    version: 24,
    name: 'funding authorization journal and unresolved transfer guard',
    restorePrerequisiteTables: ['funding_attempts'],
    sql: `
      alter table funding_operations add column if not exists bridge_checked_at timestamptz;
      alter table funding_operations add column if not exists bridge_observation jsonb;
      create index if not exists funding_observation_queue on funding_operations(bridge_checked_at nulls first, updated_at desc)
        where lifecycle_status in ('awaiting-funds','bridging');
      create table if not exists funding_attempts (
        owner_user_id uuid not null references beta_users(id) on delete cascade,
        attempt_id uuid not null,
        wallet text not null check (wallet ~ '^0x[0-9a-f]{40}$'),
        kind text not null check (kind in ('deposit','withdraw','handoff')),
        amount_base numeric(38,0) not null check (amount_base > 0),
        intent text not null,
        reference text,
        state text not null check (state in ('reserved','submitted','confirmed','failed','cancelled')),
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        primary key (owner_user_id, attempt_id)
      );
      create unique index if not exists funding_active_action
        on funding_attempts(owner_user_id,wallet,kind) where kind <> 'handoff' and state in ('reserved','submitted');
      create unique index if not exists funding_intent_once
        on funding_attempts(owner_user_id,wallet,kind,intent) where state not in ('cancelled','failed');
    `,
  },
  {
    version: 25,
    name: 'preserve branded KOL referral code capitalization',
    sql: `
      alter table kol_links add column if not exists display_code text;
      update kol_links set display_code = code where display_code is null;
      alter table kol_links drop constraint if exists kol_links_display_code_matches;
      alter table kol_links add constraint kol_links_display_code_matches check (lower(display_code) = code);
    `,
  },
  {
    version: 26,
    name: 'perps order rejection diagnostics',
    restorePrerequisiteTables: ['perps_order_diagnostics'],
    sql: `
      create table if not exists perps_order_diagnostics (
        id uuid primary key, received_at timestamptz not null default now(),
        wallet text not null, diagnostic jsonb not null
      );
      create index if not exists perps_order_diagnostics_received on perps_order_diagnostics(received_at);
    `,
  },
  {
    version: 27,
    name: 'public venue fill audit cache',
    restorePrerequisiteTables: ['venue_scan','venue_fill'],
    sql: `
      create table if not exists venue_scan (
        address text primary key, attempted timestamptz, synced timestamptz,
        since_ms bigint, until_ms bigint, cursor text, failed boolean default false
      );
      create table if not exists venue_fill (
        address text references venue_scan(address) on delete cascade,
        trade text, oid text, side text, market text, at timestamptz, charged numeric,
        primary key(address,trade,side)
      );
      create index if not exists venue_fill_at on venue_fill(at);
    `,
  },
];

export interface MigrationResult {
  applied: { version: number; name: string }[];
  current: number;
}

/**
 * Older production databases may have a pre-campaign `kol_attributions`
 * table. Migration 17 indexes campaign_id, so repair this legacy shape before
 * replaying pending versioned migrations. Link-backed rows can be mapped to
 * their campaign without guessing or rewriting any other attribution data.
 */
async function repairLegacyKolAttributions(tx: Db): Promise<void> {
  const [relation] = await tx.query<{ exists: boolean }>(
    `select to_regclass('kol_attributions') is not null as exists`,
  );
  if (!relation?.exists) return;
  const columns = await tx.query<{ column_name: string }>(
    `select attname as column_name from pg_attribute
      where attrelid = to_regclass('kol_attributions') and attnum > 0 and not attisdropped`,
  );
  const names = new Set(columns.map((column) => column.column_name));
  if (!names.has('campaign_id')) await tx.exec('alter table kol_attributions add column campaign_id bigint');
  if (!names.has('link_id')) return;

  const linkColumns = await tx.query<{ column_name: string }>(
    `select attname as column_name from pg_attribute
      where attrelid = to_regclass('kol_links') and attnum > 0 and not attisdropped`,
  );
  if (!linkColumns.some((column) => column.column_name === 'campaign_id')) return;

  await tx.exec(`
    update kol_attributions as attribution
       set campaign_id = link.campaign_id
      from kol_links as link
     where attribution.link_id = link.id and attribution.campaign_id is null
  `);
}

/** Upgrade the earlier v16 fingerprint table shape before v20 indexes it. */
async function repairLegacyBuilderAttributionFingerprints(tx: Db): Promise<void> {
  const [relation] = await tx.query<{ exists: boolean }>(
    `select to_regclass('kol_builder_attribution_fingerprints') is not null as exists`,
  );
  if (!relation?.exists) return;

  const columns = await tx.query<{ column_name: string }>(
    `select attname as column_name from pg_attribute
      where attrelid = to_regclass('kol_builder_attribution_fingerprints') and attnum > 0 and not attisdropped`,
  );
  const names = new Set(columns.map((column) => column.column_name));
  await tx.exec(`
    alter table kol_builder_attribution_fingerprints add column if not exists attribution_id uuid;
    alter table kol_builder_attribution_fingerprints add column if not exists creator_id bigint;
    alter table kol_builder_attribution_fingerprints add column if not exists campaign_id bigint;
    alter table kol_builder_attribution_fingerprints add column if not exists link_id bigint;
    alter table kol_builder_attribution_fingerprints add column if not exists attributed_at timestamptz;
    alter table kol_builder_attribution_fingerprints add column if not exists synced_at timestamptz not null default now();
  `);

  const sourceColumns = await tx.query<{ column_name: string }>(
    `select attname as column_name from pg_attribute
      where attrelid = to_regclass('kol_attributions') and attnum > 0 and not attisdropped`,
  );
  const sourceNames = new Set(sourceColumns.map((column) => column.column_name));
  if (names.has('attribution_address') && names.has('trader_fingerprint')
      && ['address', 'attribution_id', 'creator_id', 'campaign_id', 'link_id', 'attributed_at'].every((name) => sourceNames.has(name))) {
    await tx.exec(`
      with ranked as (
        select ctid, attribution_address,
               row_number() over (partition by attribution_address order by ctid) as position
          from kol_builder_attribution_fingerprints
      )
      update kol_builder_attribution_fingerprints as mapping
         set attribution_id = case when ranked.position = 1 then attribution.attribution_id else gen_random_uuid() end,
             creator_id = attribution.creator_id,
             campaign_id = attribution.campaign_id,
             link_id = attribution.link_id,
             attributed_at = attribution.attributed_at
        from ranked
        left join kol_attributions as attribution on attribution.address = ranked.attribution_address
       where mapping.ctid = ranked.ctid and mapping.attribution_id is null
    `);
  }
  await tx.exec(`
    update kol_builder_attribution_fingerprints
       set attribution_id = gen_random_uuid()
     where attribution_id is null;
    create unique index if not exists kol_builder_attribution_attribution_id_unique
      on kol_builder_attribution_fingerprints(attribution_id);
  `);
}

/** Let v21 backfill its new receipt key while restoring the append-only guard in the same transaction. */
async function backfillLegacyRewardReceiptIds(tx: Db): Promise<void> {
  await tx.exec('alter table rewards_fills add column if not exists receipt_id text');
  await tx.exec('drop trigger if exists rewards_fills_guard on rewards_fills');
  await tx.exec(`
    update rewards_fills
       set receipt_id = trade_id || ':' || side
     where receipt_id is null
  `);
  await tx.exec(`
    create trigger rewards_fills_guard before update or delete on rewards_fills
      for each row execute function rewards_guard_history()
  `);
}

/** Apply every migration not yet recorded. Safe to call on every server start. */
export async function runMigrations(db: Db, migrations: Migration[] = MIGRATIONS): Promise<MigrationResult> {
  return db.tx(async (tx) => {
    // Take the lock first: even creating the bookkeeping table races between instances.
    await tx.query('select pg_advisory_xact_lock($1)', [LOCK_KEY]);
    await tx.exec(`
      create table if not exists schema_migrations (
        version integer primary key,
        name text not null,
        applied_at timestamptz not null default now()
      );
    `);
    await repairLegacyKolAttributions(tx);
    const done = new Set((await tx.query<{ version: number }>('select version from schema_migrations')).map((r) => Number(r.version)));
    const applied: { version: number; name: string }[] = [];
    for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
      if (done.has(m.version)) continue;
      await tx.tx(async (step) => {
        if (m.version === 20) await repairLegacyBuilderAttributionFingerprints(step);
        if (m.version === 21) await backfillLegacyRewardReceiptIds(step);
        await step.exec(m.sql);
        await step.query('insert into schema_migrations (version, name) values ($1, $2)', [m.version, m.name]);
      }).catch((error: unknown) => {
        const sqlState = typeof error === 'object' && error !== null && 'code' in error
          && typeof error.code === 'string' ? error.code : undefined;
        console.error('[rewards migration failed]', { version: m.version, name: m.name, sqlState });
        throw error;
      });
      applied.push({ version: m.version, name: m.name });
    }
    const current = Math.max(0, ...done, ...applied.map((a) => a.version));
    return { applied, current };
  });
}

/** The rewards database schema, brought up to the latest migration. */
export async function ensureRewardsSchema(db: Db): Promise<void> {
  await runMigrations(db);
}
