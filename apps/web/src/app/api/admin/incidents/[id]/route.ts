import { NextResponse, type NextRequest } from 'next/server';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { addIncidentUpdate } from '@/lib/server/status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Post an update to an incident; status "resolved" closes it (operators). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
  try {
    const db = await rewardsDb();
    const body = await readJson(req);
    await addIncidentUpdate(db, gate.address, id, body);
    await audit(db, gate.address, 'incident_updated', { target: `incident:${id}`, status: body.status });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    throw e;
  }
}
