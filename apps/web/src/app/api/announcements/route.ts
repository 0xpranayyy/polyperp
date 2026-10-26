import { NextResponse } from 'next/server';
import { activeAnnouncement, AnnouncementError } from '@/lib/server/announcements';
import { rewardsReadDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public endpoint returns only the active sitewide announcement. */
export async function GET() {
  try {
    const active = await activeAnnouncement(await rewardsReadDb());
    const announcement = active ? {
      id: active.id, message: active.message, tone: active.tone,
      ctaLabel: active.ctaLabel, ctaUrl: active.ctaUrl, endsAt: active.endsAt,
    } : null;
    return NextResponse.json({ available: true, announcement }, {
      headers: { 'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=15' },
    });
  } catch (error) {
    return NextResponse.json({ available: false, announcement: null, error: error instanceof AnnouncementError ? error.code : 'unavailable' }, {
      status: error instanceof AnnouncementError ? error.status : 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
