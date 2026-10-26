import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ activeAnnouncement: vi.fn(), rewardsReadDb: vi.fn() }));
vi.mock('@/lib/server/announcements', () => ({ activeAnnouncement: mocks.activeAnnouncement, AnnouncementError: class AnnouncementError extends Error { constructor(readonly code: string, readonly status = 400) { super(code); } } }));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsReadDb: mocks.rewardsReadDb }));

import { GET } from './route';

beforeEach(() => { mocks.activeAnnouncement.mockReset(); mocks.rewardsReadDb.mockReset(); mocks.rewardsReadDb.mockResolvedValue({}); });

describe('public announcement endpoint', () => {
  it('returns only active display fields, not operator identity or admin history', async () => {
    mocks.activeAnnouncement.mockResolvedValue({ id: 4, message: 'Scheduled maintenance', tone: 'maintenance', ctaLabel: '/status', ctaUrl: '/status', endsAt: '2026-10-27T00:00:00.000Z', createdBy: '0xprivate', updatedBy: '0xprivate', state: 'published' });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: true, announcement: {
      id: 4, message: 'Scheduled maintenance', tone: 'maintenance', ctaLabel: '/status', ctaUrl: '/status', endsAt: '2026-10-27T00:00:00.000Z',
    } });
  });

  it('returns an explicit unavailable state rather than a false empty result when the database is unavailable', async () => {
    mocks.rewardsReadDb.mockRejectedValue(new Error('database unavailable'));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ available: false, announcement: null });
  });
});
