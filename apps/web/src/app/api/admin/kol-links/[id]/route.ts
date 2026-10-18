import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { updateKolLink } from '@/lib/server/kol-attribution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  const id = Number((await context.params).id);
  if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ error: 'link_not_found' }, { status: 404, headers: noStore });
  try {
    const db = await rewardsDb();
    await updateKolLink(db, id, await readJson(req));
    await audit(db, gate.address, 'kol_link_updated', { linkId: id });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    if ((e as { code?: string })?.code === '23505') return NextResponse.json({ error: 'slug_or_code_in_use' }, { status: 409, headers: noStore });
    return NextResponse.json({ error: 'internal' }, { status: 500, headers: noStore });
  }
}
