import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { gateAdmin } from '@/lib/server/admin/auth';
import { listUsers, type UserFilter, type UserSort } from '@/lib/server/admin/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Every wallet PerpsX knows about, with activity, Rewards, email and restriction status. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ available: false, rows: [], total: 0 }, { headers: noStore });
  const q = req.nextUrl.searchParams;
  const result = await listUsers(await rewardsDb(), {
    q: q.get('q') ?? undefined,
    filter: (q.get('filter') ?? 'all') as UserFilter,
    sort: (q.get('sort') ?? 'last_seen') as UserSort,
    limit: Number(q.get('limit') ?? 50),
    offset: Number(q.get('offset') ?? 0),
  });
  return NextResponse.json({ available: true, ...result }, { headers: noStore });
}
