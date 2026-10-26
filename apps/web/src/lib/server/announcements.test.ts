import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from './rewards/db';
import { wrapPglite } from './rewards/pglite';
import { runMigrations } from './rewards/migrations';
import { activeAnnouncement, AnnouncementError, listAnnouncements, parseAnnouncementInput, saveAnnouncement } from './announcements';

const NOW = new Date('2026-10-26T12:00:00.000Z');
const OPERATOR = `0x${'a'.repeat(40)}`;
const input = (overrides: Record<string, unknown> = {}) => ({
  action: 'publish', message: 'Maintenance at 18:00 UTC', tone: 'maintenance', ctaLabel: '/status', ctaUrl: '/status',
  startsAt: NOW.toISOString(), endsAt: null, ...overrides,
});

let db: Db;
beforeAll(async () => {
  db = wrapPglite(new PGlite());
  await runMigrations(db);
});

describe('sitewide announcements', () => {
  it('validates plain content, paired CTA fields, secure URLs, and UTC timestamps', () => {
    expect(() => parseAnnouncementInput(input({ ctaUrl: 'javascript:alert(1)' }))).toThrowError(AnnouncementError);
    expect(() => parseAnnouncementInput(input({ ctaLabel: 'Open', ctaUrl: null }))).toThrowError('incomplete_cta');
    expect(() => parseAnnouncementInput(input({ startsAt: '2026-10-26T12:00:00' }))).toThrowError('invalid_starts_at');
    expect(parseAnnouncementInput(input({ ctaUrl: 'https://perpsx.example/status' })).ctaUrl).toBe('https://perpsx.example/status');
  });

  it('publishes only within the UTC window and unpublishing preserves the record and audit history', async () => {
    const saved = await saveAnnouncement(db, OPERATOR, input({ endsAt: '2026-10-26T12:01:00.000Z' }), NOW);
    expect(saved.state).toBe('published');
    expect((await activeAnnouncement(db, NOW))?.id).toBe(saved.id);
    expect(await activeAnnouncement(db, new Date('2026-10-26T12:01:00.000Z'))).toBeNull();

    const edited = await saveAnnouncement(db, OPERATOR, input({ id: saved.id, action: 'save', message: 'Updated maintenance notice', endsAt: '2026-10-26T12:01:00.000Z' }), NOW);
    expect(edited.state).toBe('published');
    expect((await activeAnnouncement(db, NOW))?.message).toBe('Updated maintenance notice');
    const [editAudit] = await db.query<{ detail: { previous: { message: string }; current: { message: string } } }>(
      `select detail from site_announcement_audit where announcement_id=$1 and action='edited'`, [saved.id]);
    expect(editAudit.detail).toMatchObject({ previous: { message: saved.message }, current: { message: 'Updated maintenance notice' } });

    await saveAnnouncement(db, OPERATOR, { action: 'unpublish', id: saved.id }, NOW);
    expect(await activeAnnouncement(db, NOW)).toBeNull();
    const records = await listAnnouncements(db, NOW);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ id: saved.id, state: 'disabled', effectiveState: 'disabled' });
    expect(records[0].audit.map((item) => item.action)).toEqual(['unpublished', 'edited', 'published']);
  });

  it('schedules future starts, enforces a single non-overlapping published window, and keeps the boundary exclusive', async () => {
    const startsAt = '2026-10-26T13:00:00.000Z';
    const scheduled = await saveAnnouncement(db, OPERATOR, input({ message: 'Future notice', startsAt, endsAt: '2026-10-26T14:00:00.000Z' }), NOW);
    expect(scheduled.state).toBe('scheduled');
    expect(await activeAnnouncement(db, new Date('2026-10-26T12:59:59.999Z'))).toBeNull();
    expect((await activeAnnouncement(db, new Date(startsAt)))?.id).toBe(scheduled.id);
    expect(await activeAnnouncement(db, new Date('2026-10-26T14:00:00.000Z'))).toBeNull();

    await expect(saveAnnouncement(db, OPERATOR, input({ message: 'Conflicting notice', startsAt: '2026-10-26T13:30:00.000Z' }), NOW))
      .rejects.toMatchObject({ code: 'schedule_conflict', status: 409 });
  });

  it('saves drafts without exposing them publicly', async () => {
    const draft = await saveAnnouncement(db, OPERATOR, input({ action: 'save', message: 'Unpublished draft' }), NOW);
    expect(draft.state).toBe('draft');
    expect((await activeAnnouncement(db, NOW))?.message).not.toBe('Unpublished draft');
    expect((await listAnnouncements(db, NOW)).some((entry) => entry.id === draft.id && entry.effectiveState === 'draft')).toBe(true);
  });
});
