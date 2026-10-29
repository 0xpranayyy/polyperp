import type { Db } from '../rewards/db';
import { RewardsError } from '../rewards/service';

/**
 * Marketing campaigns. Only wallets with a confirmed email that opted in to
 * product email are ever reached, never restricted wallets, and never more
 * than one marketing email per wallet every FREQUENCY_CAP_DAYS across all
 * campaigns. Every send is deduplicated in email_sends:
 *   broadcast / once-only automated  ref 'mkt:<id>'
 *   repeating automated              ref 'mkt:<id>:<bucket of repeat_days>'
 */
export const SEGMENTS = {
  all: 'Everyone who opted in',
  never_traded: 'Confirmed email over a day ago, never traded',
  deposited_no_trade: 'Deposited but never traded',
  first_fill_24h: 'First fill in the last 24 hours',
  active_7d: 'Active in the last 7 days',
  inactive_7d: 'Traded before, inactive for 7+ days',
} as const;
export type Segment = keyof typeof SEGMENTS;

export const FREQUENCY_CAP_DAYS = 3;

export interface CampaignContent {
  title: string;
  intro: string;
  items: { title: string; body: string }[];
  ctaLabel: string;
  ctaUrl: string;
}

export interface Campaign {
  id: number;
  name: string;
  kind: 'broadcast' | 'automated';
  segment: Segment;
  content: CampaignContent;
  enabled: boolean;
  repeatDays: number | null;
  createdBy: string;
  updatedAt: string;
  lastRunAt: string | null;
  sentTotal: number;
  failedTotal: number;
}

const SEGMENT_SQL: Record<Segment, string> = {
  all: 'true',
  never_traded: "not coalesce(a.traded, false) and s.verified_at < now() - interval '1 day'",
  deposited_no_trade: 'coalesce(a.deposited, false) and not coalesce(a.traded, false)',
  first_fill_24h: "a.first_fill >= now() - interval '1 day'",
  active_7d: "a.last_at >= now() - interval '7 days'",
  inactive_7d: "coalesce(a.traded, false) and a.last_at < now() - interval '7 days'",
};

export const isSegment = (s: unknown): s is Segment => typeof s === 'string' && s in SEGMENTS;

/** Opted-in, confirmed, unrestricted wallets in a segment. */
export async function audience(db: Db, segment: Segment): Promise<{ address: string; email: string }[]> {
  return db.query<{ address: string; email: string }>(
    `with subs as (
       select address, email, verified_at from email_subscriptions
       where verified_at is not null and coalesce((prefs->>'product')::boolean, false)
     ), a as (
       select address, max(at) as last_at,
         bool_or(type in ('order_placed', 'order_filled')) as traded,
         bool_or(type = 'deposit') as deposited,
         min(at) filter (where type = 'order_filled') as first_fill
       from activity_events where address is not null group by address
     )
     select s.address, s.email from subs s
     left join a using (address)
     left join wallet_bans b using (address)
     where b.address is null and (${SEGMENT_SQL[segment]})
     order by s.address`);
}

function toCampaign(r: Record<string, unknown>): Campaign {
  const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
  return {
    id: Number(r.id), name: String(r.name), kind: r.kind as Campaign['kind'], segment: r.segment as Segment,
    content: (typeof r.content === 'string' ? JSON.parse(r.content) : r.content) as CampaignContent,
    enabled: !!r.enabled, repeatDays: r.repeat_days == null ? null : Number(r.repeat_days), createdBy: String(r.created_by),
    updatedAt: iso(r.updated_at)!, lastRunAt: iso(r.last_run_at), sentTotal: Number(r.sent_total), failedTotal: Number(r.failed_total),
  };
}

export async function listCampaigns(db: Db): Promise<(Campaign & { audience: number })[]> {
  const rows = (await db.query<Record<string, unknown>>('select * from campaigns order by kind, id')).map(toCampaign);
  return Promise.all(rows.map(async (c) => ({ ...c, audience: (await audience(db, c.segment)).length })));
}

export async function getCampaign(db: Db, id: number): Promise<Campaign> {
  const [r] = await db.query<Record<string, unknown>>('select * from campaigns where id = $1', [id]);
  if (!r) throw new RewardsError('campaign_not_found', 404);
  return toCampaign(r);
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Validate editor input. Throws RewardsError with a field-specific code. */
export function parseCampaignInput(b: Record<string, unknown>): Omit<Campaign, 'id' | 'createdBy' | 'updatedAt' | 'lastRunAt' | 'sentTotal' | 'failedTotal' | 'enabled'> {
  const name = str(b.name, 80);
  if (!name) throw new RewardsError('name_required', 400);
  const kind = b.kind === 'automated' ? 'automated' : b.kind === 'broadcast' ? 'broadcast' : null;
  if (!kind) throw new RewardsError('invalid_kind', 400);
  if (!isSegment(b.segment)) throw new RewardsError('invalid_segment', 400);
  const c = (b.content ?? {}) as Record<string, unknown>;
  const ctaUrl = str(c.ctaUrl, 300);
  const content: CampaignContent = {
    title: str(c.title, 120),
    intro: str(c.intro, 400),
    items: (Array.isArray(c.items) ? c.items : []).slice(0, 6)
      .map((i) => ({ title: str((i as Record<string, unknown>)?.title, 120), body: str((i as Record<string, unknown>)?.body, 600) }))
      .filter((i) => i.title && i.body),
    ctaLabel: str(c.ctaLabel, 40) || 'Open PerpsX',
    ctaUrl: /^https:\/\/(www\.)?perpsxdex\.xyz(\/|$)/.test(ctaUrl) ? ctaUrl : 'https://www.perpsxdex.xyz/',
  };
  if (!content.title || !content.intro) throw new RewardsError('title_and_intro_required', 400);
  const repeat = b.repeatDays == null || b.repeatDays === '' ? null : Number(b.repeatDays);
  if (repeat != null && (!Number.isInteger(repeat) || repeat < 7 || repeat > 365)) throw new RewardsError('invalid_repeat_days', 400);
  return { name, kind, segment: b.segment, content, repeatDays: kind === 'automated' ? repeat : null };
}

export async function saveCampaign(db: Db, actor: string, id: number | null, b: Record<string, unknown>): Promise<number> {
  const c = parseCampaignInput(b);
  if (id == null) {
    const [r] = await db.query<{ id: unknown }>(
      `insert into campaigns (name, kind, segment, content, repeat_days, created_by) values ($1, $2, $3, $4::jsonb, $5, $6) returning id`,
      [c.name, c.kind, c.segment, JSON.stringify(c.content), c.repeatDays, actor]);
    return Number(r.id);
  }
  const rows = await db.query(
    `update campaigns set name = $2, kind = $3, segment = $4, content = $5::jsonb, repeat_days = $6, updated_at = now() where id = $1 returning id`,
    [id, c.name, c.kind, c.segment, JSON.stringify(c.content), c.repeatDays]);
  if (!rows.length) throw new RewardsError('campaign_not_found', 404);
  return id;
}

export async function setEnabled(db: Db, id: number, enabled: boolean): Promise<void> {
  const [c] = await db.query<{ kind: string }>('select kind from campaigns where id = $1', [id]);
  if (!c) throw new RewardsError('campaign_not_found', 404);
  if (c.kind !== 'automated') throw new RewardsError('only_automated_can_be_enabled', 400);
  await db.query('update campaigns set enabled = $2, updated_at = now() where id = $1', [id, enabled]);
}

/** Adds UTM tags so visits from a campaign can be told apart. */
export function trackedUrl(url: string, campaignId: number): string {
  try {
    const u = new URL(url);
    u.searchParams.set('utm_source', 'email');
    u.searchParams.set('utm_medium', 'campaign');
    u.searchParams.set('utm_campaign', `c${campaignId}`);
    return u.toString();
  } catch { return url; }
}

export function sendRef(c: Pick<Campaign, 'id' | 'kind' | 'repeatDays'>, now: number): string {
  if (c.kind === 'automated' && c.repeatDays) return `mkt:${c.id}:${Math.floor(now / (c.repeatDays * 86_400_000))}`;
  return `mkt:${c.id}`;
}

/** A marketing email went to this wallet within the frequency cap. */
async function recentlyEmailed(db: Db, address: string, now: number): Promise<boolean> {
  const rows = await db.query(
    "select 1 from email_sends where address = $1 and ref like 'mkt:%' and sent_at > $2 limit 1",
    [address, new Date(now - FREQUENCY_CAP_DAYS * 86_400_000)]);
  return rows.length > 0;
}

export type Sender = (to: { address: string; email: string }, c: Campaign) => Promise<void>;

export interface RunResult { campaignId: number; audience: number; sent: number; skipped: number; failed: number }

/**
 * Send a campaign to its segment. Each wallet gets it at most once per ref and
 * never within the frequency cap. `limit` bounds one run (Resend allows about
 * two requests a second); the next run continues where this one stopped.
 */
export async function runCampaign(db: Db, c: Campaign, send: Sender, opts: { now?: number; limit?: number; pauseMs?: number } = {}): Promise<RunResult> {
  const now = opts.now ?? Date.now();
  const limit = opts.limit ?? 400;
  const ref = sendRef(c, now);
  const people = await audience(db, c.segment);
  const result: RunResult = { campaignId: c.id, audience: people.length, sent: 0, skipped: 0, failed: 0 };
  for (const p of people) {
    if (result.sent + result.failed >= limit) break;
    const already = await db.query('select 1 from email_sends where address = $1 and ref = $2', [p.address, ref]);
    const repeated = c.kind === 'automated' && c.repeatDays != null
      ? await db.query(
        'select 1 from email_sends where address = $1 and ref like $2 and sent_at > $3 limit 1',
        [p.address, `mkt:${c.id}:%`, new Date(now - c.repeatDays * 86_400_000)])
      : [];
    if (already.length || repeated.length || (await recentlyEmailed(db, p.address, now))) { result.skipped++; continue; }
    const claimed = await db.query('insert into email_sends (address, ref, sent_at) values ($1, $2, $3) on conflict do nothing returning ref', [p.address, ref, new Date(now)]);
    if (!claimed.length) { result.skipped++; continue; }
    try {
      await send(p, c);
      result.sent++;
    } catch {
      await db.query('delete from email_sends where address = $1 and ref = $2', [p.address, ref]);
      result.failed++;
    }
    if (opts.pauseMs) await new Promise((r) => setTimeout(r, opts.pauseMs));
  }
  await db.query(
    'update campaigns set last_run_at = $2, sent_total = sent_total + $3, failed_total = failed_total + $4 where id = $1',
    [c.id, new Date(now), result.sent, result.failed]);
  return result;
}

/** The daily job: every enabled automated campaign. */
export async function runAutomations(db: Db, send: Sender, opts: { now?: number; pauseMs?: number } = {}): Promise<RunResult[]> {
  const rows = (await db.query<Record<string, unknown>>("select * from campaigns where kind = 'automated' and enabled order by id")).map(toCampaign);
  const out: RunResult[] = [];
  for (const c of rows) out.push(await runCampaign(db, c, send, { ...opts, limit: 200 }));
  return out;
}
