import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Db } from './rewards/db';
import { RewardsError } from './rewards/service';

export const KOL_COOKIE = 'px_kol_first_touch';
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

function validateSlug(value: unknown, field: string): string {
  const slug = slugify(value);
  if (!SLUG.test(slug) || RESERVED.has(slug)) throw new RewardsError(`invalid_${field}`, 400);
  return slug;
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
      `insert into kol_links (campaign_id, code, label, platform, destination_path, created_by)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [campaign.id, linkCode, linkLabel, platform, destination, operator],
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
  const [campaign] = await db.query('select id from kol_campaigns where id = $1', [campaignId]);
  if (!campaign) throw new RewardsError('campaign_not_found', 404);
  const [link] = await db.query<{ id: number }>(
    `insert into kol_links (campaign_id, code, label, platform, destination_path, created_by)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [campaignId, code, label, platform, destination, operator],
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

export async function listKolCampaigns(db: Db, options: { page: number; pageSize: number; search: string; period: KolPeriod }) {
  const since = options.period === 'all' ? null : new Date(Date.now() - Number(options.period.slice(0, -1)) * (options.period.endsWith('d') ? 86_400_000 : 1));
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
            coalesce(connected.value, 0) as connected_wallets,
            coalesce(orders.value, 0) as order_wallets,
            coalesce(fills.traders, 0) as reported_fill_wallets,
            coalesce(fills.fill_count, 0) as reported_fills,
            coalesce(fills.volume, 0) as reported_volume,
            coalesce(retained.value, 0) as returned_after_7d,
            coalesce(beta_admissions.value, 0) as beta_admissions,
            coalesce(links.items, '[]'::json) as links
     from kol_campaigns c join kol_creators k on k.id = c.creator_id
     left join lateral (select sum(d.clicks) as value from kol_links l join kol_link_click_daily d on d.link_id = l.id
       where l.campaign_id = c.id and ($1::timestamptz is null or d.day >= to_char($1::date, 'YYYY-MM-DD'))) clicks on true
     left join lateral (select count(*) as value from kol_attributions a where a.campaign_id = c.id and ($1::timestamptz is null or a.created_at >= $1)) signups on true
     left join lateral (select count(distinct a.address) as value from kol_attributions a join activity_events e on e.address = a.address
       where a.campaign_id = c.id and e.verified and e.type = 'wallet_connected' and e.at >= a.first_click_at and ($1::timestamptz is null or e.at >= $1)) connected on true
     left join lateral (select count(distinct a.address) as value from kol_attributions a join activity_events e on e.address = a.address
       where a.campaign_id = c.id and e.verified and e.type = 'order_placed' and e.at >= a.first_click_at and ($1::timestamptz is null or e.at >= $1)) orders on true
     left join lateral (select count(distinct a.address) as traders, count(*) as fill_count, sum(e.notional_usd) as volume
       from kol_attributions a join activity_events e on e.address = a.address
       where a.campaign_id = c.id and e.verified and e.type = 'order_filled' and e.at >= a.first_click_at and ($1::timestamptz is null or e.at >= $1)) fills on true
     left join lateral (select count(distinct a.address) as value from kol_attributions a join activity_events e on e.address = a.address
       where a.campaign_id = c.id and e.verified and e.at >= a.first_click_at + interval '7 days'
         and ($1::timestamptz is null or e.at >= $1) and ($1::timestamptz is null or a.created_at >= $1)) retained on true
     left join lateral (select count(*) as value from beta_redemptions r join beta_invite_codes i on i.id = r.invite_id
       join kol_invite_batches b on b.id = i.kol_batch_id where b.campaign_id = c.id and ($1::timestamptz is null or r.redeemed_at >= $1)) beta_admissions on true
     left join lateral (select json_agg(json_build_object('id', l.id, 'code', l.code, 'label', l.label, 'platform', l.platform,
       'destinationPath', l.destination_path, 'active', l.active, 'clicks', coalesce(d.value, 0), 'createdAt', l.created_at,
       'signups', (select count(*) from kol_attributions a where a.link_id = l.id and ($1::timestamptz is null or a.created_at >= $1)),
       'orderWallets', (select count(distinct a.address) from kol_attributions a join activity_events e on e.address = a.address
         where a.link_id = l.id and e.verified and e.type = 'order_placed' and e.at >= a.first_click_at and ($1::timestamptz is null or e.at >= $1)),
       'reportedFills', (select count(*) from kol_attributions a join activity_events e on e.address = a.address
         where a.link_id = l.id and e.verified and e.type = 'order_filled' and e.at >= a.first_click_at and ($1::timestamptz is null or e.at >= $1)),
       'reportedVolume', (select coalesce(sum(e.notional_usd), 0) from kol_attributions a join activity_events e on e.address = a.address
         where a.link_id = l.id and e.verified and e.type = 'order_filled' and e.at >= a.first_click_at and ($1::timestamptz is null or e.at >= $1)),
       'betaAdmissions', (select count(*) from beta_redemptions r join beta_invite_codes i on i.id = r.invite_id
         join kol_invite_batches b on b.id = i.kol_batch_id where b.link_id = l.id and ($1::timestamptz is null or r.redeemed_at >= $1))
       )
       order by l.id) as items from kol_links l left join lateral (
         select sum(clicks) as value from kol_link_click_daily where link_id = l.id
           and ($1::timestamptz is null or day >= to_char($1::date, 'YYYY-MM-DD'))
       ) d on true where l.campaign_id = c.id) links on true
     where ($2 = '%%' or k.name ilike $2 or k.slug ilike $2 or c.name ilike $2 or c.platform ilike $2)
     order by c.created_at desc, c.id desc limit $3 offset $4`,
    [since, search, options.pageSize, (options.page - 1) * options.pageSize],
  );
  return {
    page: options.page, pageSize: options.pageSize, total: numeric(totalRow?.total), period: options.period,
    attributionWindowDays: KOL_ATTRIBUTION_DAYS,
    campaigns: rows.map((r) => ({
      id: numeric(r.id), creatorId: numeric(r.creator_id), creatorName: String(r.creator_name), creatorSlug: String(r.creator_slug),
      creatorStatus: String(r.creator_status), name: String(r.name), platform: String(r.platform), status: String(r.status),
      startsAt: r.starts_at ? new Date(r.starts_at as string).toISOString() : null,
      endsAt: r.ends_at ? new Date(r.ends_at as string).toISOString() : null,
      createdAt: new Date(r.created_at as string).toISOString(), clicks: numeric(r.clicks), signups: numeric(r.signups),
      connectedWallets: numeric(r.connected_wallets), orderWallets: numeric(r.order_wallets), reportedFillWallets: numeric(r.reported_fill_wallets),
      reportedFills: numeric(r.reported_fills), reportedVolume: numeric(r.reported_volume), returnedAfter7d: numeric(r.returned_after_7d),
      betaAdmissions: numeric(r.beta_admissions),
      links: typeof r.links === 'string' ? JSON.parse(r.links) : r.links,
    })),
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
     where l.id = $1
       and (c.starts_at is null or c.starts_at <= to_timestamp($3 / 1000.0))
       and (c.ends_at is null or c.ends_at > to_timestamp($3 / 1000.0))`, [touch.linkId, a, touch.clickedAt],
  );
  if (!row || new Date(row.joined_at).getTime() < touch.clickedAt) return false;
  const inserted = await db.query(
    `insert into kol_attributions (address, creator_id, campaign_id, link_id, first_click_at)
     values ($1, $2, $3, $4, to_timestamp($5 / 1000.0)) on conflict (address) do nothing returning address`,
    [a, row.creator_id, row.campaign_id, row.link_id, touch.clickedAt],
  );
  return inserted.length > 0;
}
