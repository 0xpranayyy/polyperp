import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { gateAdmin } from '@/lib/server/admin/auth';
import { listUsers, type UserFilter, type UserSort } from '@/lib/server/admin/users';
import { audit } from '@/lib/server/admin/controls';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Operator-only user-level list; access is recorded in the append-only audit log. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ available: false, rows: [], total: 0 }, { headers: noStore });
  const q = req.nextUrl.searchParams;
  const db = await rewardsDb();
  const result = await listUsers(db, {
    q: q.get('q') ?? undefined,
    filter: (q.get('filter') ?? 'all') as UserFilter,
    sort: (q.get('sort') ?? 'last_seen') as UserSort,
    limit: Number(q.get('limit') ?? 50),
    offset: Number(q.get('offset') ?? 0),
  });
  await audit(db, gate.address, 'user_list_view', { filter: q.get('filter') ?? 'all', sort: q.get('sort') ?? 'last_seen', limit: result.rows.length });
  return NextResponse.json({ available: true, ...result }, { headers: noStore });
}
