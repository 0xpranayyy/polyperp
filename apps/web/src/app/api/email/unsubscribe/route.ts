import { NextResponse, type NextRequest } from 'next/server';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { emailFeatureEnabled } from '@/lib/server/email/notify';
import { applyUnsubscribe, checkUnsubscribe } from '@/lib/server/email/subscriptions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function params(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const scope = q.get('s') === 'product' ? 'product' : 'all';
  return { address: (q.get('a') ?? '').toLowerCase(), scope: scope as 'all' | 'product', sig: q.get('sig') ?? '' };
}

/** From an email link: show a confirmation page (links are prefetched by mail scanners, so GET changes nothing). */
export async function GET(req: NextRequest) {
  return NextResponse.redirect(new URL(`/email/unsubscribe?${req.nextUrl.searchParams.toString()}`, req.nextUrl.origin), 303);
}

/** One-click unsubscribe (RFC 8058) and the confirmation page's button. */
export async function POST(req: NextRequest) {
  const { address, scope, sig } = params(req);
  if (!emailFeatureEnabled() || !/^0x[0-9a-f]{40}$/.test(address) || !checkUnsubscribe(address, scope, sig)) {
    return NextResponse.json({ error: 'invalid_link' }, { status: 400 });
  }
  await applyUnsubscribe(await rewardsDb(), address, scope);
  const wantsHtml = (req.headers.get('accept') ?? '').includes('text/html');
  return wantsHtml
    ? NextResponse.redirect(new URL(`/email/unsubscribe?done=1&s=${scope}`, req.nextUrl.origin), 303)
    : NextResponse.json({ ok: true });
}
