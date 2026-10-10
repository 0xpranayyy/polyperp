import 'server-only';
import { createElement } from 'react';
import type { Db } from '../rewards/db';
import { LiquidationWarningEmail, PriceAlertEmail, VerifyEmail, WelcomeEmail } from '@/emails';
import { emailConfigured, sendEmail } from './send';
import { claimSend, releaseSend, unsubscribeUrl, type EmailPrefs, type Subscription } from './subscriptions';
import type { SyncedAlert } from './alerts';

/** Email notifications need Resend, the database and the signing secret. */
export function emailFeatureEnabled(): boolean {
  return emailConfigured() && !!process.env.DATABASE_URL?.trim() && (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const fmtTime = (t: number) => new Date(t).toUTCString().replace(/:\d\d GMT$/, ' UTC');

export async function sendVerificationEmail(origin: string, address: string, email: string, token: string): Promise<void> {
  await sendEmail({
    to: email,
    subject: 'Confirm your email for PerpsX alerts',
    react: createElement(VerifyEmail, { appUrl: origin, verifyUrl: `${origin}/api/email/verify?token=${encodeURIComponent(token)}`, walletShort: short(address) }),
    kind: 'transactional',
    tag: 'verify',
  });
}

export async function sendWelcomeEmail(origin: string, sub: Subscription): Promise<void> {
  await sendEmail({ to: sub.email, subject: 'Email alerts are on for PerpsX', react: createElement(WelcomeEmail, { appUrl: origin, walletShort: short(sub.address) }), kind: 'transactional', tag: 'welcome' });
}

/** Send once per `ref`; if sending fails the claim is released so a later attempt can retry. */
async function sendOnce(db: Db, sub: Subscription, ref: string, send: () => Promise<unknown>): Promise<boolean> {
  if (!(await claimSend(db, sub.address, ref))) return false;
  try { await send(); return true; } catch (e) { await releaseSend(db, sub.address, ref); throw e; }
}

export async function sendPriceAlertEmail(db: Db, origin: string, sub: Subscription, alert: SyncedAlert, mark: number): Promise<boolean> {
  if (!sub.verified || !sub.prefs.priceAlerts) return false;
  return sendOnce(db, sub, `alert:${alert.id}`, () => sendEmail({
    to: sub.email,
    subject: `${alert.symbol} is ${alert.direction} $${alert.price.toLocaleString('en-US')}`,
    react: createElement(PriceAlertEmail, {
      appUrl: origin, unsubscribeUrl: unsubscribeUrl(origin, sub.address, 'all'), marketId: alert.marketId, symbol: alert.symbol,
      direction: alert.direction, targetPrice: alert.price, markPrice: mark, triggeredAt: fmtTime(alert.triggeredAt ?? Date.now()),
    }),
    kind: 'transactional',
    unsubscribeUrl: unsubscribeUrl(origin, sub.address, 'all'),
    tag: 'price-alert',
  }));
}

export interface LiquidationPayload { marketId: string; symbol: string; side: 'long' | 'short'; size: number; leverage: number; markPrice: number; liquidationPrice: number; margin: number }

/** At most one warning per market and side every 6 hours. */
export async function sendLiquidationEmail(db: Db, origin: string, sub: Subscription, p: LiquidationPayload, now = Date.now()): Promise<boolean> {
  if (!sub.verified || !sub.prefs.liquidation) return false;
  const bucket = Math.floor(now / (6 * 60 * 60 * 1000));
  return sendOnce(db, sub, `liq:${p.marketId}:${p.side}:${bucket}`, () => sendEmail({
    to: sub.email,
    subject: `${p.symbol} ${p.side} is close to liquidation`,
    react: createElement(LiquidationWarningEmail, { appUrl: origin, unsubscribeUrl: unsubscribeUrl(origin, sub.address, 'all'), ...p }),
    kind: 'transactional',
    unsubscribeUrl: unsubscribeUrl(origin, sub.address, 'all'),
    tag: 'liquidation',
  }));
}

export function prefsFrom(body: unknown, current: EmailPrefs): EmailPrefs {
  const b = (body ?? {}) as Partial<Record<keyof EmailPrefs, unknown>>;
  return {
    priceAlerts: typeof b.priceAlerts === 'boolean' ? b.priceAlerts : current.priceAlerts,
    liquidation: typeof b.liquidation === 'boolean' ? b.liquidation : current.liquidation,
    product: typeof b.product === 'boolean' ? b.product : current.product,
  };
}
