import { NextResponse, type NextRequest } from 'next/server';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { emailFeatureEnabled, sendWelcomeEmail } from '@/lib/server/email/notify';
import { originOf } from '@/lib/server/email/http';
import { claimSend, confirmVerification, getSubscription } from '@/lib/server/email/subscriptions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The link from the confirmation email. Redirects to Settings with the result. */
export async function GET(req: NextRequest) {
  const back = (result: string) => NextResponse.redirect(new URL(`/settings?email=${result}`, originOf(req)), 303);
  if (!emailFeatureEnabled()) return back('unavailable');
  const db = await rewardsDb();
  const address = await confirmVerification(db, req.nextUrl.searchParams.get('token') ?? '');
  if (!address) return back('invalid');
  const sub = await getSubscription(db, address);
  if (sub && (await claimSend(db, address, `welcome:${sub.email}`))) {
    await sendWelcomeEmail(originOf(req), sub).catch(() => undefined);
  }
  return back('verified');
}
