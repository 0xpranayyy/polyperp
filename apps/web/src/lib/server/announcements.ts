import 'server-only';
import type { Db } from './rewards/db';

export type AnnouncementTone = 'info' | 'promo' | 'maintenance' | 'warning';
export type AnnouncementState = 'draft' | 'scheduled' | 'published' | 'disabled';
export type AnnouncementAction = 'save' | 'publish' | 'unpublish';

export interface AnnouncementInput {
  id?: number;
  action: AnnouncementAction;
  message: string;
  tone: AnnouncementTone;
  ctaLabel: string | null;
  ctaUrl: string | null;
  startsAt: string;
  endsAt: string | null;
}

export interface Announcement {
  id: number;
  message: string;
  tone: AnnouncementTone;
  ctaLabel: string | null;
  ctaUrl: string | null;
  startsAt: string;
  endsAt: string | null;
  state: AnnouncementState;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

export interface AnnouncementAudit {
  action: string;
  actor: string;
  at: string;
}

export class AnnouncementError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code); }
}

const TONES: AnnouncementTone[] = ['info', 'promo', 'maintenance', 'warning'];
const ACTIONS: AnnouncementAction[] = ['save', 'publish', 'unpublish'];
const LOCK_KEY = 5_808_088_074;

function utcDate(value: unknown, field: string, optional = false): Date | null {
  if (optional && (value == null || value === '')) return null;
  if (typeof value !== 'string' || !value.endsWith('Z')) throw new AnnouncementError(`invalid_${field}`);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new AnnouncementError(`invalid_${field}`);
  return date;
}

function safeUrl(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\\]/.test(value)) throw new AnnouncementError('invalid_cta_url');
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) throw new Error('unsafe URL');
    return url.toString();
  } catch { throw new AnnouncementError('invalid_cta_url'); }
}

export function parseAnnouncementInput(input: Record<string, unknown>): AnnouncementInput {
  const action = input.action;
  if (typeof action !== 'string' || !ACTIONS.includes(action as AnnouncementAction)) throw new AnnouncementError('invalid_action');
  let id: number | undefined;
  if (input.id != null) {
    id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new AnnouncementError('invalid_id');
  }
  if (action === 'unpublish') {
    if (!id) throw new AnnouncementError('invalid_id');
    return { id, action: 'unpublish', message: '', tone: 'info', ctaLabel: null, ctaUrl: null, startsAt: new Date(0).toISOString(), endsAt: null };
  }
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (message.length < 1 || message.length > 500) throw new AnnouncementError('invalid_message');
  const tone = typeof input.tone === 'string' ? input.tone : '';
  if (!TONES.includes(tone as AnnouncementTone)) throw new AnnouncementError('invalid_tone');
  const ctaLabel = typeof input.ctaLabel === 'string' && input.ctaLabel.trim() ? input.ctaLabel.trim() : null;
  if (ctaLabel && (ctaLabel.length > 40 || /[<>\r\n]/.test(ctaLabel))) throw new AnnouncementError('invalid_cta_label');
  const ctaUrl = safeUrl(input.ctaUrl);
  if ((ctaLabel == null) !== (ctaUrl == null)) throw new AnnouncementError('incomplete_cta');
  const startsAt = utcDate(input.startsAt, 'starts_at')!;
  const endsAt = utcDate(input.endsAt, 'ends_at', true);
  if (endsAt && endsAt <= startsAt) throw new AnnouncementError('invalid_window');
  return { ...(id ? { id } : {}), action: action as AnnouncementAction, message, tone: tone as AnnouncementTone, ctaLabel, ctaUrl, startsAt: startsAt.toISOString(), endsAt: endsAt?.toISOString() ?? null };
}

function mapAnnouncement(row: Record<string, unknown>): Announcement {
  const iso = (value: unknown) => value == null ? null : new Date(value as string | Date).toISOString();
  return {
    id: Number(row.id), message: String(row.message), tone: row.tone as AnnouncementTone,
    ctaLabel: row.cta_label == null ? null : String(row.cta_label), ctaUrl: row.cta_url == null ? null : String(row.cta_url),
    startsAt: iso(row.starts_at)!, endsAt: iso(row.ends_at), state: row.state as AnnouncementState,
    createdBy: String(row.created_by), createdAt: iso(row.created_at)!, updatedBy: String(row.updated_by), updatedAt: iso(row.updated_at)!,
  };
}

export async function activeAnnouncement(db: Pick<Db, 'query'>, now = new Date()): Promise<Announcement | null> {
  const rows = await db.query<Record<string, unknown>>(
    `select * from site_announcements where state in ('scheduled','published') and starts_at <= $1 and (ends_at is null or ends_at > $1) order by starts_at desc, id desc limit 2`, [now]);
  if (rows.length > 1) throw new AnnouncementError('multiple_active', 503);
  return rows[0] ? mapAnnouncement(rows[0]) : null;
}

export async function listAnnouncements(db: Db, now = new Date()): Promise<(Announcement & { effectiveState: 'draft' | 'scheduled' | 'active' | 'expired' | 'disabled'; audit: AnnouncementAudit[] })[]> {
  const rows = await db.query<Record<string, unknown>>('select * from site_announcements order by created_at desc, id desc limit 100');
  if (!rows.length) return [];
  const ids = rows.map((row) => Number(row.id));
  const audits = await db.query<Record<string, unknown>>(
    'select announcement_id, action, actor, at from site_announcement_audit where announcement_id = any($1::bigint[]) order by at desc, id desc', [ids]);
  return rows.map((row) => {
    const announcement = mapAnnouncement(row);
    const effectiveState = announcement.state === 'disabled' || announcement.state === 'draft' ? announcement.state
      : new Date(announcement.startsAt) > now ? 'scheduled'
      : announcement.endsAt && new Date(announcement.endsAt) <= now ? 'expired' : 'active';
    return { ...announcement, effectiveState, audit: audits.filter((item) => Number(item.announcement_id) === announcement.id).slice(0, 10).map((item) => ({ action: String(item.action), actor: String(item.actor), at: new Date(item.at as string | Date).toISOString() })) };
  });
}

export async function saveAnnouncement(db: Db, actor: string, raw: Record<string, unknown>, now = new Date()): Promise<Announcement> {
  const input = parseAnnouncementInput(raw);
  return db.tx(async (tx) => {
    await tx.query('select pg_advisory_xact_lock($1)', [LOCK_KEY]);
    if (input.action === 'unpublish') {
      const [previous] = await tx.query<Record<string, unknown>>('select * from site_announcements where id=$1 for update', [input.id]);
      if (!previous) throw new AnnouncementError('not_found', 404);
      const [row] = await tx.query<Record<string, unknown>>(
        `update site_announcements set state='disabled',updated_by=$2,updated_at=now() where id=$1 returning *`, [input.id, actor]);
      const announcement = mapAnnouncement(row);
      await tx.query(`insert into site_announcement_audit (announcement_id, actor, action, detail) values ($1,$2,'unpublished',$3::jsonb)`,
        [announcement.id, actor, JSON.stringify({ previous: mapAnnouncement(previous), current: announcement })]);
      return announcement;
    }
    const [existing] = input.id ? await tx.query<Record<string, unknown>>('select * from site_announcements where id=$1 for update', [input.id]) : [];
    if (input.id && !existing) throw new AnnouncementError('not_found', 404);
    const state: AnnouncementState = input.action === 'save'
      ? (existing?.state as AnnouncementState | undefined) ?? 'draft'
      : new Date(input.startsAt) > now ? 'scheduled' : 'published';
    if (state === 'scheduled' || state === 'published') {
      if (input.endsAt && new Date(input.endsAt) <= now) throw new AnnouncementError('already_expired');
      const overlap = await tx.query<{ id: unknown }>(
        `select id from site_announcements where id <> coalesce($1::bigint, 0) and state in ('scheduled','published')
          and tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)') limit 1`,
        [input.id ?? null, input.startsAt, input.endsAt]);
      if (overlap.length) throw new AnnouncementError('schedule_conflict', 409);
    }
    let row: Record<string, unknown>;
    let action: string;
    if (input.id) {
      const [updated] = await tx.query<Record<string, unknown>>(
        `update site_announcements set message=$2,tone=$3,cta_label=$4,cta_url=$5,starts_at=$6,ends_at=$7,state=$8,updated_by=$9,updated_at=now()
          where id=$1 returning *`,
        [input.id, input.message, input.tone, input.ctaLabel, input.ctaUrl, input.startsAt, input.endsAt, state, actor]);
      row = updated;
      action = input.action === 'publish' ? state : 'edited';
    } else {
      const [created] = await tx.query<Record<string, unknown>>(
        `insert into site_announcements (message,tone,cta_label,cta_url,starts_at,ends_at,state,created_by,updated_by)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$8) returning *`,
        [input.message, input.tone, input.ctaLabel, input.ctaUrl, input.startsAt, input.endsAt, state, actor]);
      row = created;
      action = input.action === 'save' ? 'created' : state;
    }
    const announcement = mapAnnouncement(row);
    await tx.query('insert into site_announcement_audit (announcement_id, actor, action, detail) values ($1,$2,$3,$4::jsonb)',
      [announcement.id, actor, action, JSON.stringify({ previous: existing ? mapAnnouncement(existing) : null, current: announcement })]);
    return announcement;
  });
}
