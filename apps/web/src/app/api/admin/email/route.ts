import { createElement } from 'react';
import { NextResponse, type NextRequest } from 'next/server';
import { createHash } from 'node:crypto';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { ProductUpdateEmail } from '@/emails';
import { emailFeatureEnabled } from '@/lib/server/email/notify';
import { sendEmail } from '@/lib/server/email/send';
import { claimSend, getSubscription, unsubscribeUrl, verifiedSubscribers } from '@/lib/server/email/subscriptions';
import { APP_URL } from '@/lib/brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Subscriber counts for the dashboard. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!emailFeatureEnabled()) return NextResponse.json({ enabled: false }, { headers: noStore });
  const db = await rewardsDb();
  const [row] = await db.query<{ total: string | number; verified: string | number }>(
    'select count(*) as total, count(verified_at) as verified from email_subscriptions');
  const product = (await verifiedSubscribers(db, 'product')).length;
  const own = await getSubscription(db, gate.address);
  return NextResponse.json({ enabled: true, total: Number(row.total), verified: Number(row.verified), productOptIn: product, ownEmailVerified: !!own?.verified }, { headers: noStore });
}

/**
 * Send a product update (operators only). `test: true` sends only to the
 * operator's own verified email. A real send goes once per subscriber who
 * opted in to product news, and is recorded in the audit log.
 */
export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  if (!emailFeatureEnabled()) return NextResponse.json({ error: 'email_not_configured' }, { status: 409, headers: noStore });
  const b = await req.json().catch(() => ({}));
  const items = Array.isArray(b.items) ? b.items.filter((i: { title?: unknown; body?: unknown }) => typeof i?.title === 'string' && typeof i?.body === 'string').slice(0, 6) : [];
  const content = {
    title: String(b.title ?? '').trim().slice(0, 120),
    intro: String(b.intro ?? '').trim().slice(0, 400),
    items: items.map((i: { title: string; body: string }) => ({ title: i.title.slice(0, 120), body: i.body.slice(0, 600) })),
    ctaLabel: String(b.ctaLabel ?? 'Open PerpsX').trim().slice(0, 40),
    ctaUrl: /^https:\/\//.test(String(b.ctaUrl ?? '')) ? String(b.ctaUrl) : APP_URL,
  };
  if (!content.title || !content.intro) return NextResponse.json({ error: 'title_and_intro_required' }, { status: 400, headers: noStore });

  const db = await rewardsDb();
  const send = (sub: { address: string; email: string }) => sendEmail({
    to: sub.email,
    subject: content.title,
    react: createElement(ProductUpdateEmail, { appUrl: APP_URL, unsubscribeUrl: unsubscribeUrl(APP_URL, sub.address, 'product'), ...content }),
    kind: 'marketing',
    unsubscribeUrl: unsubscribeUrl(APP_URL, sub.address, 'product'),
    tag: 'product-update',
  });

  if (b.test === true) {
    const own = await getSubscription(db, gate.address);
    if (!own?.verified) return NextResponse.json({ error: 'verify_your_own_email_first' }, { status: 400, headers: noStore });
    await send(own);
    return NextResponse.json({ ok: true, test: true }, { headers: noStore });
  }

  const ref = `product:${createHash('sha256').update(content.title + content.intro).digest('hex').slice(0, 16)}`;
  const subs = await verifiedSubscribers(db, 'product');
  await audit(db, gate.address, 'email_broadcast_started', { title: content.title, recipients: subs.length });
  let sent = 0;
  let failed = 0;
  for (const sub of subs) {
    if (!(await claimSend(db, sub.address, ref))) continue;
    try { await send(sub); sent++; } catch { failed++; }
    // Stay under Resend's default rate limit of 2 requests per second.
    await new Promise((r) => setTimeout(r, 550));
  }
  await audit(db, gate.address, 'email_broadcast_finished', { title: content.title, sent, failed });
  return NextResponse.json({ ok: true, sent, failed }, { headers: noStore });
}
