import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Db } from './rewards/db';
import { RewardsError } from './rewards/service';

export const KOL_COOKIE = 'px_kol_first_touch';
/** The most recently opened valid KOL link, used only to identify that link in the welcome UI. */
export const KOL_INVITATION_COOKIE = 'px_kol_invitation_context';
export const KOL_ATTRIBUTION_DAYS = 30;
const MAX_AGE_MS = KOL_ATTRIBUTION_DAYS * 24 * 60 * 60 * 1000;
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const RESERVED = new Set(['admin', 'api', 'auth', 'legal', 'r', 'trade', 'wallet', 'rewards', 'settings', 'markets', 'profile', 'status', 'docs']);

export type KolPeriod = '7d' | '30d' | '90d' | 'all';
export const isKolPeriod = (value: unknown): value is KolPeriod => value === '7d' || value === '30d' || value === '90d' || value === 'all';
const clean = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const slugify = (v: unknown) => clean(v, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const dateValue = (v: unknown): Date | null => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) throw new RewardsError('invalid_date', 400);
  return new Date(v);
};
const numeric = (v: unknown) => Number(v ?? 0);

/** Rolling views use UTC calendar dates (including the current partial day) and [start, end) event bounds. */
export function kolUtcWindow(period: KolPeriod, now = Date.now()) {
  const end = new Date(now);
  const today = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  const days = period === 'all' ? null : Number(period.slice(0, -1));
  const start = days == null ? null : new Date(today - (days - 1) * 86_400_000);
  return {
    from: start?.toISOString() ?? null,
    to: end.toISOString(),
    fromDay: start?.toISOString().slice(0, 10) ?? null,
    throughDay: end.toISOString().slice(0, 10),
    timezone: 'UTC' as const,
    includesCurrentPartialDay: true as const,
  };
}

export async function kolReceiptMappingHealth(db: Pick<Db, 'query'>, now = Date.now()) {
  try {
    const [state] = await db.query<{ kol_mapping_synced_at: string | null; kol_mapping_error: string | null; receipt_coverage_start: string | null; can_read_mapping: boolean; can_read_earnings: boolean }>(
      `select kol_mapping_synced_at, kol_mapping_error, receipt_coverage_start,
              coalesce(has_table_privilege(current_user, to_regclass('public.kol_builder_attribution_fingerprints'), 'select'), false) as can_read_mapping,
              coalesce(has_table_privilege(current_user, to_regclass('public.perps_builder_earnings'), 'select'), false) as can_read_earnings
         from perps_builder_ingestion_state where singleton = true`,
    );
    const syncedAt = state?.kol_mapping_synced_at ? new Date(state.kol_mapping_synced_at).getTime() : Number.NaN;
    const fresh = Number.isFinite(syncedAt) && now >= syncedAt && now - syncedAt <= 10 * 60_000;
    const canReadReceiptTables = state?.can_read_mapping === true && state?.can_read_earnings === true;
    return { available: Boolean(state) && fresh && !state?.kol_mapping_error && canReadReceiptTables, syncedAt: Number.isFinite(syncedAt) ? new Date(syncedAt).toISOString() : null,
      receiptCoverageFrom: state?.receipt_coverage_start ? new Date(state.receipt_coverage_start).toISOString() : null,
      reason: state?.kol_mapping_error
        ? 'The worker could not synchronize KOL-to-receipt fingerprints.'
        : !state
          ? 'Builder ingestion health is unavailable; verified receipt metrics are unavailable.'
          : !canReadReceiptTables
            ? 'The builder analytics read role cannot read the tables required for KOL receipt matching; verified receipt metrics are unavailable.'
            : fresh ? null : 'The worker has not recently synchronized KOL-to-receipt fingerprints.' };
  } catch {
    return { available: false, syncedAt: null, receiptCoverageFrom: null, reason: 'KOL receipt matching has not been migrated or synchronized.' };
  }
}

type ReceiptDb = Pick<Db, 'query'>;
const receiptDimensions = { creator: 'creator_id', campaign: 'campaign_id', link: 'link_id', attribution: 'attribution_id' } as const;
type ReceiptDimension = keyof typeof receiptDimensions;

/** Query the dedicated receipt store only. Keys are stable app attribution/campaign IDs. */
async function receiptRollups(db: ReceiptDb | undefined, dimension: ReceiptDimension, ids: readonly (string | number)[], window: ReturnType<typeof kolUtcWindow>) {
  if (!db || ids.length === 0) return new Map<string, Record<string, unknown>>();
  const column = receiptDimensions[dimension];
  const rows = await db.query<Record<string, unknown>>(
    `select m.${column}::text as key, count(distinct e.trader_fingerprint)::int as traders,
       count(distinct e.earning_id)::int as fills, coalesce(sum(e.notional), 0)::text as notional,
       count(distinct e.earning_id) filter (where e.buy)::int as buy_fills,
       count(distinct e.earning_id) filter (where not e.buy)::int as sell_fills,
       coalesce(sum(e.notional) filter (where e.buy), 0)::text as buy_notional,
       coalesce(sum(e.notional) filter (where not e.buy), 0)::text as sell_notional,
       count(distinct e.earning_id) filter (where e.liquidity_side = 'maker')::int as maker_fills,
       count(distinct e.earning_id) filter (where e.liquidity_side = 'taker')::int as taker_fills,
       coalesce((select jsonb_agg(jsonb_build_object('asset', fees.fee_asset, 'amount', fees.amount) order by fees.fee_asset)
         from (select e2.fee_asset, sum(e2.builder_fee)::text as amount from kol_builder_attribution_fingerprints m2
           join perps_builder_earnings e2 on e2.trader_fingerprint = m2.trader_fingerprint
          where m2.${column} = m.${column} and e2.occurred_at >= m2.attributed_at
            and ($1::timestamptz is null or e2.occurred_at >= $1) and e2.occurred_at < $2 group by e2.fee_asset) fees), '[]'::jsonb) as builder_fees_by_asset,
       min(e.occurred_at) as first_fill_at, max(e.occurred_at) as last_fill_at,
       count(distinct (e.occurred_at at time zone 'UTC')::date)::int as active_days
     from kol_builder_attribution_fingerprints m
     join perps_builder_earnings e on e.trader_fingerprint = m.trader_fingerprint
     where m.${column} = any($3::${dimension === 'attribution' ? 'uuid' : 'bigint'}[])
       and e.occurred_at >= m.attributed_at and ($1::timestamptz is null or e.occurred_at >= $1) and e.occurred_at < $2
     group by m.${column}`,
    [window.from, window.to, ids],
  );
  return new Map(rows.map((row) => {
    const fees = Array.isArray(row.builder_fees_by_asset) ? row.builder_fees_by_asset as { asset: string; amount: string }[] : [];
    return [String(row.key), { ...row, builder_fees_by_asset: fees.map((fee) => ({
      ...fee,
      amount: fee.amount.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1'),
    })) }];
  }));
}

/** KOL rollups use unique attributions across all of that creator's campaigns. */
export async function listKolCreatorAnalytics(db: Db, period: KolPeriod, receiptMetricsAvailable: boolean, now = Date.now(), receiptDb?: ReceiptDb) {
  const window = kolUtcWindow(period, now);
  const rows = await db.query<Record<string, unknown>>(
    `select k.id, k.name, k.slug, k.status,
       (select count(*)::int from kol_campaigns c where c.creator_id = k.id) as campaigns,
       (select count(*)::int from kol_links l join kol_campaigns c on c.id = l.campaign_id where c.creator_id = k.id) as codes,
       (select count(*)::int from kol_registrations r where r.creator_id = k.id
         and ($1::timestamptz is null or r.registered_at >= $1) and r.registered_at < $2) as authenticated_accounts,
       (select count(distinct a.address)::int from kol_attributions a where a.creator_id = k.id
         and ($1::timestamptz is null or a.attributed_at >= $1) and a.attributed_at < $2) as referred_users,
       (select coalesce(sum(d.clicks), 0)::int from kol_link_click_daily d join kol_links l on l.id = d.link_id join kol_campaigns c on c.id = l.campaign_id
         where c.creator_id = k.id and ($3::text is null or d.day >= $3) and d.day <= $4) as click_requests,
       (select count(distinct admissions.user_id)::int from (
          select r.user_id, r.redeemed_at as admitted_at from beta_redemptions r
            join beta_invite_codes i on i.id = r.invite_id join kol_invite_batches b on b.id = i.kol_batch_id
            where b.campaign_id in (select id from kol_campaigns where creator_id = k.id)
          union all
          select r.user_id, r.beta_admitted_at as admitted_at from kol_registrations r
            where r.creator_id = k.id and r.beta_admitted_at is not null
        ) admissions where ($1::timestamptz is null or admissions.admitted_at >= $1) and admissions.admitted_at < $2) as beta_admissions,
       (select count(*)::int from activity_events e join kol_attributions a on a.address = e.address
         where a.creator_id = k.id and e.source = 'browser_reported' and e.verified and e.type = 'order_placed'
         and e.at >= a.attributed_at and ($1::timestamptz is null or e.at >= $1) and e.at < $2) as reported_orders,
       (select count(*)::int from activity_events e join kol_attributions a on a.address = e.address
         where a.creator_id = k.id and e.source = 'browser_reported' and e.verified and e.type = 'order_filled'
         and e.at >= a.attributed_at and ($1::timestamptz is null or e.at >= $1) and e.at < $2) as reported_fills,
       (select coalesce(sum(e.notional_usd), 0) from activity_events e join kol_attributions a on a.address = e.address
         where a.creator_id = k.id and e.source = 'browser_reported' and e.verified and e.type = 'order_filled'
         and e.at >= a.attributed_at and ($1::timestamptz is null or e.at >= $1) and e.at < $2) as reported_volume
     from kol_creators k order by k.name, k.id`,
    [window.from, window.to, window.fromDay, window.throughDay],
  );
  const receipts = receiptMetricsAvailable ? await receiptRollups(receiptDb, 'creator', rows.map((r) => Number(r.id)), window) : new Map();
  return {
    period, window,
    kols: rows.map((row) => ({
      id: numeric(row.id), name: String(row.name), slug: String(row.slug), status: String(row.status),
      campaigns: numeric(row.campaigns), codes: numeric(row.codes), referredUsers: numeric(row.referred_users),
      authenticatedAccounts: numeric(row.authenticated_accounts),
      clickRequests: numeric(row.click_requests), betaAdmissions: numeric(row.beta_admissions),
      reportedOrders: numeric(row.reported_orders), reportedFills: numeric(row.reported_fills), reportedVolume: numeric(row.reported_volume),
      verifiedTraders: receiptMetricsAvailable ? numeric(receipts.get(String(row.id))?.traders) : null,
      verifiedFills: receiptMetricsAvailable ? numeric(receipts.get(String(row.id))?.fills) : null,
      verifiedVolume: receiptMetricsAvailable ? numeric(receipts.get(String(row.id))?.notional) : null,
      verifiedBuilderFeesByAsset: receiptMetricsAvailable ? receipts.get(String(row.id))?.builder_fees_by_asset ?? [] : null,
      verifiedActiveFillDays: receiptMetricsAvailable ? numeric(receipts.get(String(row.id))?.active_days) : null,
      firstVerifiedFillAt: receiptMetricsAvailable ? receipts.get(String(row.id))?.first_fill_at ?? null : null,
      lastVerifiedFillAt: receiptMetricsAvailable ? receipts.get(String(row.id))?.last_fill_at ?? null : null,
      depositors: null, confirmedDeposits: null, confirmedWithdrawals: null,
    })),
    sources: { reportedActivity: 'browser_reported', verifiedTrading: receiptMetricsAvailable ? 'polymarket_builder_receipts' : null,
      deposits: null, withdrawals: null },
  };
}
const secret = () => {
  const key = process.env.REWARDS_JWT_SECRET?.trim();
  if (!key || key.length < 32) throw new RewardsError('attribution_unavailable', 503);
  return key;
};

function signature(value: string): string {
  return createHmac('sha256', secret()).update('perpsx-kol-attribution-v1:').update(value).digest('base64url');
}

export function kolAttributionReady(): boolean {
  return (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32;
}

export function makeKolCookie(linkId: number, clickedAt = Date.now()): string {
  const value = `${linkId}.${clickedAt}`;
  return `${value}.${signature(value)}`;
}

export function readKolCookie(raw: string | undefined, now = Date.now()): { linkId: number; clickedAt: number } | null {
  if (!raw) return null;
  const match = /^([1-9]\d{0,15})\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if (!match) return null;
  const value = `${match[1]}.${match[2]}`;
  const expected = Buffer.from(signature(value));
  const actual = Buffer.from(match[3]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const clickedAt = Number(match[2]);
  const linkId = Number(match[1]);
  if (!Number.isSafeInteger(linkId) || clickedAt > now || now - clickedAt > MAX_AGE_MS) return null;
  return { linkId, clickedAt };
}

/** Records first-touch only for an eligible newly authenticated PerpsX account. */
export async function recordKolRegistration(db: Db, userId: string, rawCookie: string | undefined, now = Date.now()): Promise<boolean> {
  const touch = readKolCookie(rawCookie, now);
  if (!touch) return false;
  return db.tx(async (tx) => {
    const rows = await tx.query<{ user_id: string }>(
      `insert into kol_registrations (user_id, creator_id, campaign_id, link_id, first_click_at, registered_at)
       select u.id, c.creator_id, c.id, l.id, to_timestamp($3::double precision / 1000), u.created_at
         from beta_users u
         join kol_links l on l.id = $2 and l.active = true
         join kol_campaigns c on c.id = l.campaign_id and c.status = 'active'
         join kol_creators k on k.id = c.creator_id and k.status = 'active'
        where u.id = $1::uuid and u.erased_at is null
          and u.created_at >= to_timestamp($3::double precision / 1000)
          and u.created_at <= to_timestamp($3::double precision / 1000) + interval '30 days'
          and (c.starts_at is null or c.starts_at <= u.created_at)
          and (c.ends_at is null or c.ends_at > u.created_at)
       on conflict (user_id) do nothing returning user_id`,
      [userId, touch.linkId, touch.clickedAt],
    );
    if (!rows.length) return false;

    // A validated, eligible KOL link is itself a beta admission. Keep this in
    // the same transaction as first-touch registration; never replace a
    // pre-existing or revoked entitlement.
    const entitlement = await tx.query<{ user_id: string }>(
      `insert into beta_entitlements (user_id, status, source)
       values ($1, 'active', 'invite') on conflict (user_id) do nothing returning user_id`,
      [userId],
    );
    if (entitlement.length) {
      await tx.query(
        `update kol_registrations set beta_admitted_at = to_timestamp($2::double precision / 1000)
         where user_id = $1::uuid and beta_admitted_at is null`,
        [userId, now],
      );
    }
    return true;
  });
}

function validateSlug(value: unknown, field: string): string {
  const slug = slugify(value);
  if (!SLUG.test(slug) || RESERVED.has(slug)) throw new RewardsError(`invalid_${field}`, 400);
  return slug;
}

function displayLinkCode(value: unknown, canonical: string): string {
  const submitted = clean(value, 40);
  return submitted.toLowerCase() === canonical ? submitted : canonical;
}

async function assertNoRewardsCodeCollision(db: Pick<Db, 'query'>, code: string) {
  const [existing] = await db.query('select 1 from rewards_accounts where referral_code = upper($1) limit 1', [code]);
  if (existing) throw new RewardsError('slug_or_code_in_use', 409);
}

function validateDestination(value: unknown): string {
  const path = clean(value || '/', 300);
  if (!path.startsWith('/') || path.startsWith('//') || /[\s\\]/.test(path) || /[\u0000-\u001f]/.test(path)) {
    throw new RewardsError('invalid_destination', 400);
  }
  return path;
}

export function safeKolDestination(value: unknown): string {
  try { return validateDestination(value); } catch { return '/'; }
}

export interface KolCreateInput {
  creatorId?: number | null;
  creatorName?: string;
  creatorSlug?: string;
  campaignName: string;
  platform: string;
  startsAt?: string | null;
  endsAt?: string | null;
  linkCode: string;
  linkLabel: string;
  destinationPath?: string;
}

export async function createKolCampaign(db: Db, input: KolCreateInput, operator: string) {
  const name = clean(input.campaignName, 100);
  const platform = clean(input.platform, 40).toLowerCase();
  const linkLabel = clean(input.linkLabel, 80);
  if (!name || !platform || !linkLabel) throw new RewardsError('required_fields', 400);
  const startsAt = dateValue(input.startsAt);
  const endsAt = dateValue(input.endsAt);
  if (startsAt && endsAt && endsAt <= startsAt) throw new RewardsError('invalid_date_range', 400);
  const linkCode = validateSlug(input.linkCode, 'link_code');
  const destination = validateDestination(input.destinationPath);

  return db.tx(async (tx) => {
    await assertNoRewardsCodeCollision(tx, linkCode);
    let creatorId = Number(input.creatorId) || 0;
    if (creatorId) {
      const [found] = await tx.query('select id from kol_creators where id = $1', [creatorId]);
      if (!found) throw new RewardsError('creator_not_found', 404);
    } else {
      const creatorName = clean(input.creatorName, 100);
      if (!creatorName) throw new RewardsError('creator_name_required', 400);
      const creatorSlug = validateSlug(input.creatorSlug, 'creator_slug');
      const [creator] = await tx.query<{ id: number }>(
        `insert into kol_creators (name, slug, created_by) values ($1, $2, $3) returning id`,
        [creatorName, creatorSlug, operator],
      );
      creatorId = Number(creator.id);
    }
    const [campaign] = await tx.query<{ id: number }>(
      `insert into kol_campaigns (creator_id, name, platform, starts_at, ends_at, created_by)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [creatorId, name, platform, startsAt, endsAt, operator],
    );
    const [link] = await tx.query<{ id: number }>(
      `insert into kol_links (campaign_id, code, label, platform, destination_path, created_by, display_code)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [campaign.id, linkCode, linkLabel, platform, destination, operator, displayLinkCode(input.linkCode, linkCode)],
    );
    return { creatorId, campaignId: Number(campaign.id), linkId: Number(link.id), code: linkCode };
  });
}

export async function createKolLink(db: Db, campaignId: number, body: Record<string, unknown>, operator: string) {
  const label = clean(body.label, 80);
  const platform = clean(body.platform, 40).toLowerCase();
  if (!label || !platform) throw new RewardsError('link_label_required', 400);
  const code = validateSlug(body.code, 'link_code');
  const destination = validateDestination(body.destinationPath);
  await assertNoRewardsCodeCollision(db, code);
  const [campaign] = await db.query('select id from kol_campaigns where id = $1', [campaignId]);
  if (!campaign) throw new RewardsError('campaign_not_found', 404);
  const [link] = await db.query<{ id: number }>(
    `insert into kol_links (campaign_id, code, label, platform, destination_path, created_by, display_code)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [campaignId, code, label, platform, destination, operator, displayLinkCode(body.code, code)],
  );
  return { id: Number(link.id), code };
}

export async function updateKolCampaign(db: Db, id: number, body: Record<string, unknown>) {
  const name = clean(body.name, 100);
  const platform = clean(body.platform, 40).toLowerCase();
  const status = body.status;
  if (!name || !platform || !['active', 'paused', 'ended'].includes(String(status))) throw new RewardsError('invalid_campaign', 400);
  const startsAt = dateValue(body.startsAt);
  const endsAt = dateValue(body.endsAt);
  if (startsAt && endsAt && endsAt <= startsAt) throw new RewardsError('invalid_date_range', 400);
  const rows = await db.query(
    `update kol_campaigns set name = $2, platform = $3, status = $4, starts_at = $5, ends_at = $6, updated_at = now()
     where id = $1 returning id`, [id, name, platform, status, startsAt, endsAt],
  );
  if (!rows.length) throw new RewardsError('campaign_not_found', 404);
}

export async function updateKolCreator(db: Db, id: number, body: Record<string, unknown>) {
  const name = clean(body.name, 100);
  const status = body.status;
  if (!name || !['active', 'paused'].includes(String(status))) throw new RewardsError('invalid_creator', 400);
  const rows = await db.query('update kol_creators set name = $2, status = $3, updated_at = now() where id = $1 returning id', [id, name, status]);
  if (!rows.length) throw new RewardsError('creator_not_found', 404);
}

export async function updateKolLink(db: Db, id: number, body: Record<string, unknown>) {
  const label = clean(body.label, 80);
  const platform = clean(body.platform, 40).toLowerCase();
  if (!label || !platform || typeof body.active !== 'boolean') throw new RewardsError('invalid_link', 400);
  const code = validateSlug(body.code, 'link_code');
  const destination = validateDestination(body.destinationPath);
  const [existing] = await db.query<{ code: string }>('select code from kol_links where id = $1', [id]);
  if (!existing) throw new RewardsError('link_not_found', 404);
  if (code !== existing.code) throw new RewardsError('link_code_immutable', 409);
  const rows = await db.query(
    `update kol_links set label = $2, code = $3, platform = $4, destination_path = $5, active = $6, updated_at = now()
     where id = $1 returning id`, [id, label, code, platform, destination, body.active],
  );
  if (!rows.length) throw new RewardsError('link_not_found', 404);
}

export async function listKolCreators(db: Db) {
  return db.query<{ id: number; name: string; slug: string; status: string }>(
    'select id, name, slug, status from kol_creators order by name asc limit 500',
  );
}

export async function listKolCampaigns(db: Db, options: { page: number; pageSize: number; search: string; period: KolPeriod; receiptMetricsAvailable?: boolean; now?: number }, receiptDb?: ReceiptDb) {
  const window = kolUtcWindow(options.period, options.now);
  const receiptMetricsAvailable = options.receiptMetricsAvailable === true;
  const receiptLateral = `left join lateral (select null::int as traders, null::int as fill_count, null::numeric as notional) receipts on true`;
  const linkReceiptColumns = "'attributedReceiptFills', null, 'attributedReceiptVolume', null,";
  const search = `%${options.search.replace(/[\\%_]/g, '\\$&')}%`;
  const [totalRow] = await db.query<{ total: number }>(
    `select count(*) as total from kol_campaigns c join kol_creators k on k.id = c.creator_id
     where ($1 = '%%' or k.name ilike $1 or k.slug ilike $1 or c.name ilike $1 or c.platform ilike $1)`, [search],
  );
  const rows = await db.query<Record<string, unknown>>(
    `select c.id, c.creator_id, k.name as creator_name, k.slug as creator_slug, k.status as creator_status,
            c.name, c.platform, c.status, c.starts_at, c.ends_at, c.created_at,
            coalesce(clicks.value, 0) as clicks,
            coalesce(signups.value, 0) as signups,
            coalesce(registrations.value, 0) as authenticated_accounts,
            coalesce(connected.value, 0) as connected_wallets,
            coalesce(orders.value, 0) as order_wallets,
            coalesce(fills.traders, 0) as reported_fill_wallets,
            coalesce(fills.fill_count, 0) as reported_fills,
            coalesce(fills.volume, 0) as reported_volume,
            null::int as attributed_receipt_traders,
            null::int as attributed_receipt_fills,
            null::numeric as attributed_receipt_volume,
            coalesce(beta_admissions.value, 0) as beta_admissions,
            coalesce(links.items, '[]'::json) as links
     from kol_campaigns c join kol_creators k on k.id = c.creator_id
     left join lateral (select sum(d.clicks) as value from kol_links l join kol_link_click_daily d on d.link_id = l.id
       where l.campaign_id = c.id and ($6::text is null or d.day >= $6) and d.day <= $7) clicks on true
     left join lateral (select count(*) as value from kol_attributions a where a.campaign_id = c.id and ($1::timestamptz is null or a.attributed_at >= $1) and a.attributed_at < $2) signups on true
     left join lateral (select count(*) as value from kol_registrations r where r.campaign_id = c.id and ($1::timestamptz is null or r.registered_at >= $1) and r.registered_at < $2) registrations on true
     left join lateral (select count(distinct a.address) as value from kol_attributions a join activity_events e on e.address = a.address
       where a.campaign_id = c.id and e.source = 'browser_reported' and e.verified and e.type = 'wallet_connected' and e.at >= a.attributed_at and e.at < $2 and ($1::timestamptz is null or e.at >= $1)) connected on true
     left join lateral (select count(distinct a.address) as value from kol_attributions a join activity_events e on e.address = a.address
       where a.campaign_id = c.id and e.source = 'browser_reported' and e.verified and e.type = 'order_placed' and e.at >= a.attributed_at and e.at < $2 and ($1::timestamptz is null or e.at >= $1)) orders on true
     left join lateral (select count(distinct a.address) as traders, count(*) as fill_count, sum(e.notional_usd) as volume
       from kol_attributions a join activity_events e on e.address = a.address
       where a.campaign_id = c.id and e.source = 'browser_reported' and e.verified and e.type = 'order_filled' and e.at >= a.attributed_at and e.at < $2 and ($1::timestamptz is null or e.at >= $1)) fills on true
     ${receiptLateral}
     left join lateral (select count(distinct admissions.user_id) as value from (
       select r.user_id, r.redeemed_at as admitted_at from beta_redemptions r join beta_invite_codes i on i.id = r.invite_id
         join kol_invite_batches b on b.id = i.kol_batch_id where b.campaign_id = c.id
       union all
       select r.user_id, r.beta_admitted_at as admitted_at from kol_registrations r where r.campaign_id = c.id and r.beta_admitted_at is not null
     ) admissions where ($1::timestamptz is null or admissions.admitted_at >= $1) and admissions.admitted_at < $2) beta_admissions on true
     left join lateral (select json_agg(json_build_object('id', l.id, 'code', l.code, 'displayCode', l.display_code, 'label', l.label, 'platform', l.platform,
       'destinationPath', l.destination_path, 'active', l.active, 'clicks', coalesce(d.value, 0), 'createdAt', l.created_at,
       'signups', (select count(*) from kol_attributions a where a.link_id = l.id and ($1::timestamptz is null or a.attributed_at >= $1) and a.attributed_at < $2),
       'authenticatedAccounts', (select count(*) from kol_registrations r where r.link_id = l.id and ($1::timestamptz is null or r.registered_at >= $1) and r.registered_at < $2),
       'orderWallets', (select count(distinct a.address) from kol_attributions a join activity_events e on e.address = a.address
         where a.link_id = l.id and e.source = 'browser_reported' and e.verified and e.type = 'order_placed' and e.at >= a.attributed_at and e.at < $2 and ($1::timestamptz is null or e.at >= $1)),
       'reportedFills', (select count(*) from kol_attributions a join activity_events e on e.address = a.address
         where a.link_id = l.id and e.source = 'browser_reported' and e.verified and e.type = 'order_filled' and e.at >= a.attributed_at and e.at < $2 and ($1::timestamptz is null or e.at >= $1)),
       'reportedVolume', (select coalesce(sum(e.notional_usd), 0) from kol_attributions a join activity_events e on e.address = a.address
         where a.link_id = l.id and e.source = 'browser_reported' and e.verified and e.type = 'order_filled' and e.at >= a.attributed_at and e.at < $2 and ($1::timestamptz is null or e.at >= $1)),
       ${linkReceiptColumns}
       'betaAdmissions', (select count(distinct admissions.user_id) from (
         select r.user_id, r.redeemed_at as admitted_at from beta_redemptions r join beta_invite_codes i on i.id = r.invite_id
           join kol_invite_batches b on b.id = i.kol_batch_id where b.link_id = l.id
         union all
         select r.user_id, r.beta_admitted_at as admitted_at from kol_registrations r where r.link_id = l.id and r.beta_admitted_at is not null
       ) admissions where ($1::timestamptz is null or admissions.admitted_at >= $1) and admissions.admitted_at < $2)
       )
       order by l.id) as items from kol_links l left join lateral (
         select sum(clicks) as value from kol_link_click_daily where link_id = l.id
           and ($6::text is null or day >= $6) and day <= $7
       ) d on true where l.campaign_id = c.id) links on true
     where ($3 = '%%' or k.name ilike $3 or k.slug ilike $3 or c.name ilike $3 or c.platform ilike $3)
     order by c.created_at desc, c.id desc limit $4 offset $5`,
    [window.from, window.to, search, options.pageSize, (options.page - 1) * options.pageSize, window.fromDay, window.throughDay],
  );
  const campaignReceipts = receiptMetricsAvailable ? await receiptRollups(receiptDb, 'campaign', rows.map((r) => Number(r.id)), window) : new Map();
  const linkIds = rows.flatMap((r) => {
    const value = typeof r.links === 'string' ? JSON.parse(r.links) : r.links;
    return Array.isArray(value) ? value.map((link: { id: number }) => Number(link.id)) : [];
  });
  const linkReceipts = receiptMetricsAvailable ? await receiptRollups(receiptDb, 'link', linkIds, window) : new Map();
  return {
    page: options.page, pageSize: options.pageSize, total: numeric(totalRow?.total), period: options.period,
    window,
    attributionWindowDays: KOL_ATTRIBUTION_DAYS,
    campaigns: rows.map((r) => {
      const rawLinks = typeof r.links === 'string' ? JSON.parse(r.links) : r.links;
      const links = Array.isArray(rawLinks) ? rawLinks.map((link) => ({
        ...link,
        attributedReceiptFills: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.fills) : null,
        attributedReceiptVolume: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.notional) : null,
        attributedReceiptBuyFills: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.buy_fills) : null,
        attributedReceiptSellFills: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.sell_fills) : null,
        attributedReceiptBuyNotional: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.buy_notional) : null,
        attributedReceiptSellNotional: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.sell_notional) : null,
        attributedReceiptMakerFills: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.maker_fills) : null,
        attributedReceiptTakerFills: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.taker_fills) : null,
        attributedReceiptBuilderFeesByAsset: options.receiptMetricsAvailable ? linkReceipts.get(String(link.id))?.builder_fees_by_asset ?? [] : null,
        attributedReceiptActiveFillDays: options.receiptMetricsAvailable ? numeric(linkReceipts.get(String(link.id))?.active_days) : null,
        firstAttributedReceiptAt: options.receiptMetricsAvailable ? linkReceipts.get(String(link.id))?.first_fill_at ?? null : null,
        lastAttributedReceiptAt: options.receiptMetricsAvailable ? linkReceipts.get(String(link.id))?.last_fill_at ?? null : null,
      })) : [];
      return ({
      id: numeric(r.id), creatorId: numeric(r.creator_id), creatorName: String(r.creator_name), creatorSlug: String(r.creator_slug),
      creatorStatus: String(r.creator_status), name: String(r.name), platform: String(r.platform), status: String(r.status),
      startsAt: r.starts_at ? new Date(r.starts_at as string).toISOString() : null,
      endsAt: r.ends_at ? new Date(r.ends_at as string).toISOString() : null,
      createdAt: new Date(r.created_at as string).toISOString(), clicks: numeric(r.clicks), signups: numeric(r.signups),
      authenticatedAccounts: numeric(r.authenticated_accounts),
      connectedWallets: numeric(r.connected_wallets), orderWallets: numeric(r.order_wallets), reportedFillWallets: numeric(r.reported_fill_wallets),
      reportedFills: numeric(r.reported_fills), reportedVolume: numeric(r.reported_volume),
      attributedReceiptTraders: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.traders) : null,
      attributedReceiptFills: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.fills) : null,
      attributedReceiptVolume: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.notional) : null,
      attributedReceiptBuyFills: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.buy_fills) : null,
      attributedReceiptSellFills: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.sell_fills) : null,
      attributedReceiptBuyNotional: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.buy_notional) : null,
      attributedReceiptSellNotional: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.sell_notional) : null,
      attributedReceiptMakerFills: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.maker_fills) : null,
      attributedReceiptTakerFills: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.taker_fills) : null,
      attributedReceiptBuilderFeesByAsset: options.receiptMetricsAvailable ? campaignReceipts.get(String(r.id))?.builder_fees_by_asset ?? [] : null,
      attributedReceiptActiveFillDays: options.receiptMetricsAvailable ? numeric(campaignReceipts.get(String(r.id))?.active_days) : null,
      firstAttributedReceiptAt: options.receiptMetricsAvailable ? campaignReceipts.get(String(r.id))?.first_fill_at ?? null : null,
      lastAttributedReceiptAt: options.receiptMetricsAvailable ? campaignReceipts.get(String(r.id))?.last_fill_at ?? null : null,
      betaAdmissions: numeric(r.beta_admissions),
      links,
    }); }),
  };
}

/** Operator drill-down. Wallet identifiers are returned only through its operator-gated API route. */
export async function listKolCampaignUsers(db: Db, campaignId: number, period: KolPeriod, receiptMetricsAvailable: boolean, options: { page?: number; pageSize?: number; search?: string; now?: number } = {}, receiptDb?: ReceiptDb) {
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize ?? 50)));
  const window = kolUtcWindow(period, options.now);
  const search = `%${(options.search ?? '').trim().replace(/[\\%_]/g, '\\$&')}%`;
  const [totalRow] = await db.query<{ total: number }>(
    `select count(*)::int as total from kol_attributions a join rewards_accounts ra on ra.address = a.address join kol_links l on l.id = a.link_id
      where a.campaign_id = $1 and ($2::timestamptz is null or a.attributed_at >= $2) and a.attributed_at < $3
        and ($4 = '%%' or a.address ilike $4 or l.code ilike $4 or l.label ilike $4)`,
    [campaignId, window.from, window.to, search],
  );
  const rows = await db.query<Record<string, unknown>>(
    `select a.attribution_id, a.address, a.creator_id, a.campaign_id, a.link_id, l.code, l.label,
            a.first_click_at, a.attributed_at, ra.joined_at,
            coalesce(reported.orders, 0) as reported_orders,
            coalesce(reported.fills, 0) as reported_fills,
            coalesce(reported.volume, 0) as reported_volume,
            null::int as receipt_fills, null::numeric as receipt_notional,
            null::timestamptz as first_fill_at, null::timestamptz as last_fill_at
     from kol_attributions a
     join kol_links l on l.id = a.link_id
     join rewards_accounts ra on ra.address = a.address
     left join lateral (
       select count(*) filter (where e.type = 'order_placed')::int as orders,
              count(*) filter (where e.type = 'order_filled')::int as fills,
              coalesce(sum(e.notional_usd) filter (where e.type = 'order_filled'), 0) as volume
       from activity_events e where e.address = a.address and e.source = 'browser_reported' and e.verified
         and e.at >= a.attributed_at and e.at < $2 and ($1::timestamptz is null or e.at >= $1)
     ) reported on true
     where a.campaign_id = $3 and ($1::timestamptz is null or a.attributed_at >= $1) and a.attributed_at < $2
       and ($4 = '%%' or a.address ilike $4 or l.code ilike $4 or l.label ilike $4)
     order by a.attributed_at desc, a.address desc limit $5 offset $6`,
    [window.from, window.to, campaignId, search, pageSize, (page - 1) * pageSize],
  );
  const receipts = receiptMetricsAvailable ? await receiptRollups(receiptDb, 'attribution', rows.map((r) => String(r.attribution_id)), window) : new Map();
  return {
    campaignId,
    period,
    window,
    page,
    pageSize,
    total: numeric(totalRow?.total),
    source: {
      reportedActivity: 'browser_reported',
      verifiedFills: receiptMetricsAvailable ? 'polymarket_builder_receipts' : null,
      deposits: null,
      withdrawals: null,
      accountCreatedAt: null,
    },
    users: rows.map((r) => ({
      wallet: String(r.address), linkId: numeric(r.link_id), code: String(r.code), linkLabel: String(r.label),
      firstClickAt: new Date(r.first_click_at as string).toISOString(), attributedAt: new Date(r.attributed_at as string).toISOString(),
      rewardsJoinedAt: new Date(r.joined_at as string).toISOString(),
      reportedOrders: numeric(r.reported_orders), reportedFills: numeric(r.reported_fills), reportedVolume: numeric(r.reported_volume),
      verifiedReceiptFills: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.fills) : null,
      verifiedReceiptNotional: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.notional) : null,
      verifiedReceiptBuyFills: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.buy_fills) : null,
      verifiedReceiptSellFills: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.sell_fills) : null,
      verifiedReceiptBuyNotional: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.buy_notional) : null,
      verifiedReceiptSellNotional: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.sell_notional) : null,
      verifiedReceiptMakerFills: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.maker_fills) : null,
      verifiedReceiptTakerFills: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.taker_fills) : null,
      verifiedBuilderFeesByAsset: receiptMetricsAvailable ? receipts.get(String(r.attribution_id))?.builder_fees_by_asset ?? [] : null,
      verifiedActiveFillDays: receiptMetricsAvailable ? numeric(receipts.get(String(r.attribution_id))?.active_days) : null,
      firstVerifiedFillAt: receiptMetricsAvailable && receipts.get(String(r.attribution_id))?.first_fill_at ? new Date(receipts.get(String(r.attribution_id))?.first_fill_at as string).toISOString() : null,
      lastVerifiedFillAt: receiptMetricsAvailable && receipts.get(String(r.attribution_id))?.last_fill_at ? new Date(receipts.get(String(r.attribution_id))?.last_fill_at as string).toISOString() : null,
      firstDepositAt: null, creditedDeposits: null, completedWithdrawals: null,
      accountCreatedAt: null,
    })),
  };
}

/** Event drill-down intentionally separates wallet-matched browser reports from builder receipt records. */
export async function listKolUserActivity(db: Db, campaignId: number, address: string, period: KolPeriod, receiptMetricsAvailable: boolean, now = Date.now(), receiptDb?: ReceiptDb) {
  const window = kolUtcWindow(period, now);
  const normalized = address.toLowerCase();
  const [attribution] = await db.query<Record<string, unknown>>(
    `select a.attribution_id, a.address, a.creator_id, a.campaign_id, a.link_id, a.first_click_at, a.attributed_at, ra.joined_at, l.code
       from kol_attributions a join kol_links l on l.id = a.link_id join rewards_accounts ra on ra.address = a.address
      where a.campaign_id = $1 and a.address = $2`, [campaignId, normalized],
  );
  if (!attribution) return null;
  const [reported, receipts] = await Promise.all([
    db.query<Record<string, unknown>>(
      `select id, at, type, market, side, notional_usd, reason, source, identity_kind
         from activity_events where address = $1 and source = 'browser_reported' and verified
           and at >= $2 and at < $3 and ($4::timestamptz is null or at >= $4) order by at desc limit 200`,
      [normalized, attribution.attributed_at, window.to, window.from],
    ),
    receiptMetricsAvailable && receiptDb ? receiptDb.query<Record<string, unknown>>(
      `select e.earning_id, e.trade_id, e.order_id, e.instrument_id, e.buy, e.liquidity_side, e.notional, e.fee_asset, e.builder_fee, e.occurred_at
         from kol_builder_attribution_fingerprints f join perps_builder_earnings e on e.trader_fingerprint = f.trader_fingerprint
        where f.attribution_id = $1 and e.occurred_at >= $2 and e.occurred_at < $3 and ($4::timestamptz is null or e.occurred_at >= $4)
        order by e.occurred_at desc, e.earning_id desc limit 200`,
      [attribution.attribution_id, attribution.attributed_at, window.to, window.from],
    ) : Promise.resolve([] as Record<string, unknown>[]),
  ]);
  return {
    campaignId, period, window,
    attribution: { wallet: normalized, creatorId: numeric(attribution.creator_id), campaignId: numeric(attribution.campaign_id),
      linkId: numeric(attribution.link_id), referralCode: String(attribution.code),
      firstClickAt: new Date(attribution.first_click_at as string).toISOString(),
      attributedAt: new Date(attribution.attributed_at as string).toISOString(),
      rewardsJoinedAt: new Date(attribution.joined_at as string).toISOString() },
    sources: { reportedActivity: 'browser_reported', verifiedExecutions: receiptMetricsAvailable ? 'polymarket_builder_receipts' : null,
      deposits: null, withdrawals: null },
    reportedActivity: reported.map((row) => ({ id: numeric(row.id), at: new Date(row.at as string).toISOString(), type: String(row.type),
      market: row.market ?? null, side: row.side ?? null, notional: row.notional_usd == null ? null : numeric(row.notional_usd),
      reason: row.reason ?? null, source: 'browser_reported', identityKind: String(row.identity_kind ?? 'wallet_matched') })),
    verifiedExecutions: receiptMetricsAvailable ? receipts.map((row) => ({ earningId: String(row.earning_id), tradeId: String(row.trade_id),
      orderId: String(row.order_id), instrumentId: numeric(row.instrument_id), side: row.buy ? 'buy' : 'sell',
      liquiditySide: row.liquidity_side === 'maker' || row.liquidity_side === 'taker' ? row.liquidity_side : 'unknown',
      notional: numeric(row.notional), feeAsset: String(row.fee_asset), builderFee: numeric(row.builder_fee),
      at: new Date(row.occurred_at as string).toISOString(), source: 'polymarket_builder_receipt' })) : null,
    fundingActivity: null,
  };
}

export async function resolveKolLink(db: Db, code: string) {
  const slug = slugify(code);
  if (!SLUG.test(slug)) return null;
  const [row] = await db.query<{ id: number; destination_path: string }>(
    `select l.id, l.destination_path from kol_links l
     join kol_campaigns c on c.id = l.campaign_id join kol_creators k on k.id = c.creator_id
     where l.code = $1 and l.active and c.status = 'active' and k.status = 'active'
       and (c.starts_at is null or c.starts_at <= now()) and (c.ends_at is null or c.ends_at > now())`, [slug],
  );
  return row ? { id: Number(row.id), destinationPath: safeKolDestination(row.destination_path) } : null;
}

export async function incrementKolClick(db: Db, linkId: number, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  await db.query(
    `insert into kol_link_click_daily (day, link_id, clicks) values ($1, $2, 1)
     on conflict (day, link_id) do update set clicks = kol_link_click_daily.clicks + 1`, [day, linkId],
  );
}

export async function attributeKolSignup(db: Db, address: string, rawCookie: string | undefined, now = Date.now()) {
  const touch = readKolCookie(rawCookie, now);
  if (!touch) return false;
  const a = address.toLowerCase();
  const [row] = await db.query<{ creator_id: number; campaign_id: number; link_id: number; joined_at: Date }>(
    `select k.id as creator_id, c.id as campaign_id, l.id as link_id, ra.joined_at
     from kol_links l join kol_campaigns c on c.id = l.campaign_id join kol_creators k on k.id = c.creator_id
     join rewards_accounts ra on ra.address = $2
     where l.id = $1 and l.active and c.status = 'active' and k.status = 'active'
       and (c.starts_at is null or c.starts_at <= to_timestamp($3 / 1000.0))
       and (c.ends_at is null or c.ends_at > to_timestamp($3 / 1000.0))
       and (c.starts_at is null or c.starts_at <= to_timestamp($4 / 1000.0))
       and (c.ends_at is null or c.ends_at > to_timestamp($4 / 1000.0))`, [touch.linkId, a, touch.clickedAt, now],
  );
  if (!row || new Date(row.joined_at).getTime() < touch.clickedAt) return false;
  const inserted = await db.query(
    `insert into kol_attributions (address, creator_id, campaign_id, link_id, first_click_at)
     values ($1, $2, $3, $4, to_timestamp($5 / 1000.0)) on conflict (address) do nothing returning address`,
    [a, row.creator_id, row.campaign_id, row.link_id, touch.clickedAt],
  );
  return inserted.length > 0;
}
