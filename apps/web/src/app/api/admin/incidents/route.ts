import { NextResponse, type NextRequest } from 'next/server';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { createIncident, listIncidents } from '@/lib/server/status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Status page incidents (open and the last 90 days), with authors. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ available: false }, { headers: noStore });
  return NextResponse.json({ available: true, incidents: await listIncidents(await rewardsDb(), { recentDays: 90, includeAuthors: true }) }, { headers: noStore });
}

/** Open an incident on the public status page (operators). */
export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    const db = await rewardsDb();
    const body = await readJson(req);
    const id = await createIncident(db, gate.address, body);
    await audit(db, gate.address, 'incident_created', { target: `incident:${id}`, title: body.title, impact: body.impact, status: body.status });
    return NextResponse.json({ id }, { headers: noStore });
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    throw e;
  }
}
