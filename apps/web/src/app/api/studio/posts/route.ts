import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { BlogError, listStudioPosts, saveBlogPost } from '@/lib/server/blog';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try { return NextResponse.json({ posts: await listStudioPosts(await rewardsDb()) }, { headers: noStore }); }
  catch { return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }); }
}

export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    const post = await saveBlogPost(await rewardsDb(), gate.address, await readJson(req));
    return NextResponse.json({ post }, { headers: noStore });
  } catch (error) {
    if (error instanceof BlogError) return NextResponse.json({ error: error.code }, { status: error.status, headers: noStore });
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: noStore });
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore });
  }
}
