import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOrigin, noStore } from '@/lib/server/rewards/http';
import { RewardsError } from '@/lib/server/rewards/service';
import { KOL_COOKIE } from '@/lib/server/kol-attribution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const response = NextResponse.json({ ok: true }, { headers: noStore });
    response.cookies.set(KOL_COOKIE, '', { httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 0 });
    return response;
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    return NextResponse.json({ error: 'internal' }, { status: 500, headers: noStore });
  }
}
