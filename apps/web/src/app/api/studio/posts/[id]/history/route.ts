import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { listBlogHistory, BlogError } from '@/lib/server/blog';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ error: 'invalid_id' }, { status: 400, headers: noStore });
  try { return NextResponse.json({ history: await listBlogHistory(await rewardsDb(), id) }, { headers: noStore }); }
  catch (error) {
    if (error instanceof BlogError) return NextResponse.json({ error: error.code }, { status: error.status, headers: noStore });
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore });
  }
}
