import { NextResponse, type NextRequest } from 'next/server';
import { noStore, sessionAddress } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { rateLimited } from '@/lib/server/rate-limit';
import { emailFeatureEnabled, prefsFrom, sendVerificationEmail } from '@/lib/server/email/notify';
import { gateEmail, originOf } from '@/lib/server/email/http';
import { DEFAULT_PREFS, getSubscription, maskEmail, normalizeEmail, removeSubscription, RESEND_COOLDOWN_MS, startVerification, updatePrefs } from '@/lib/server/email/subscriptions';
import { requireBetaApi } from '@/lib/server/beta/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Email notification status for the signed-in wallet. */
export async function GET(req: NextRequest) {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  if (!emailFeatureEnabled()) return NextResponse.json({ enabled: false }, { headers: noStore });
  const address = await sessionAddress(req);
  if (!address) return NextResponse.json({ enabled: true, signedIn: false }, { headers: noStore });
  const sub = await getSubscription(await rewardsDb(), address);
  return NextResponse.json({
    enabled: true, signedIn: true, address,
    email: sub ? maskEmail(sub.email) : null,
    verified: sub?.verified ?? false,
    prefs: sub?.prefs ?? DEFAULT_PREFS,
    resendAt: sub?.verifySentAt && !sub.verified ? sub.verifySentAt + RESEND_COOLDOWN_MS : null,
  }, { headers: noStore });
}

/** Add or change the email and send a confirmation link. */
export async function POST(req: NextRequest) {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const gate = await gateEmail(req);
  if (!gate.ok) return gate.response;
  const address = gate.address!;
  const body = await req.json().catch(() => ({}));
  const email = normalizeEmail(body.email);
  if (!email) return NextResponse.json({ error: 'invalid_email' }, { status: 400, headers: noStore });
  if (await rateLimited(`email-verify:${address}`, 5, 60 * 60 * 1000)) return NextResponse.json({ error: 'too_many_requests' }, { status: 429, headers: noStore });
  const db = await rewardsDb();
  const current = await getSubscription(db, address);
  if (current && current.email === email && current.verified) {
    await updatePrefs(db, address, prefsFrom(body.prefs, current.prefs));
    return NextResponse.json({ ok: true, verified: true }, { headers: noStore });
  }
  if (current?.verifySentAt && current.email === email && Date.now() - current.verifySentAt < RESEND_COOLDOWN_MS) {
    return NextResponse.json({ error: 'wait_before_resending' }, { status: 429, headers: noStore });
  }
  const token = await startVerification(db, address, email, prefsFrom(body.prefs, current?.prefs ?? DEFAULT_PREFS));
  try {
    await sendVerificationEmail(originOf(req), address, email, token);
  } catch {
    return NextResponse.json({ error: 'email_send_failed' }, { status: 502, headers: noStore });
  }
  return NextResponse.json({ ok: true, verified: false, email: maskEmail(email) }, { headers: noStore });
}

/** Change which emails are sent. */
export async function PATCH(req: NextRequest) {
  const beta = await requireBetaApi(req);
  if (!beta.ok) return beta.response;
  const gate = await gateEmail(req);
  if (!gate.ok) return gate.response;
  const db = await rewardsDb();
  const current = await getSubscription(db, gate.address!);
  if (!current) return NextResponse.json({ error: 'no_email' }, { status: 404, headers: noStore });
  const prefs = prefsFrom(await req.json().catch(() => ({})), current.prefs);
  await updatePrefs(db, gate.address!, prefs);
  return NextResponse.json({ ok: true, prefs }, { headers: noStore });
}

/** Remove the email and its send history. */
export async function DELETE(req: NextRequest) {
  const beta = await requireBetaApi(req, { recovery: true });
  if (!beta.ok) return beta.response;
  const gate = await gateEmail(req);
  if (!gate.ok) return gate.response;
  await removeSubscription(await rewardsDb(), gate.address!);
  return NextResponse.json({ ok: true }, { headers: noStore });
}
