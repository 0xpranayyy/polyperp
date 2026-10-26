import { NextResponse, type NextRequest } from 'next/server';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { gateAdmin } from '@/lib/server/admin/auth';
import { AnnouncementError, listAnnouncements, saveAnnouncement } from '@/lib/server/announcements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Announcement management is restricted to operators. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    return NextResponse.json({ announcements: await listAnnouncements(await rewardsDb()) }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore });
  }
}

export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    const announcement = await saveAnnouncement(await rewardsDb(), gate.address, await readJson(req));
    return NextResponse.json({ announcement }, { headers: noStore });
  } catch (error) {
    if (error instanceof AnnouncementError) return NextResponse.json({ error: error.code }, { status: error.status, headers: noStore });
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: noStore });
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore });
  }
}
