import 'server-only';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Db } from '../rewards/db';

/**
 * Email notification subscriptions, keyed by the signed-in wallet.
 * An address is only used after the owner clicks the link we send to it.
 */
export interface EmailPrefs {
  /** Price alerts the user set (transactional). */
  priceAlerts: boolean;
  /** Positions close to liquidation (transactional). */
  liquidation: boolean;
  /** Product news (marketing, opt-in). */
  product: boolean;
}

export const DEFAULT_PREFS: EmailPrefs = { priceAlerts: true, liquidation: true, product: false };
export const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;

export interface Subscription { address: string; email: string; verified: boolean; prefs: EmailPrefs; verifySentAt: number | null }

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, user.length - 2)))}@${domain}`;
}

export function parsePrefs(raw: unknown): EmailPrefs {
  const p = (typeof raw === 'string' ? JSON.parse(raw) : raw ?? {}) as Partial<EmailPrefs>;
  return {
    priceAlerts: typeof p.priceAlerts === 'boolean' ? p.priceAlerts : DEFAULT_PREFS.priceAlerts,
    liquidation: typeof p.liquidation === 'boolean' ? p.liquidation : DEFAULT_PREFS.liquidation,
    product: typeof p.product === 'boolean' ? p.product : DEFAULT_PREFS.product,
  };
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

type Row = { address: string; email: string; verified_at: string | Date | null; prefs: unknown; verify_sent_at: string | Date | null };
const toSub = (r: Row): Subscription => ({
  address: r.address, email: r.email, verified: !!r.verified_at, prefs: parsePrefs(r.prefs),
  verifySentAt: r.verify_sent_at ? new Date(r.verify_sent_at).getTime() : null,
});

export async function getSubscription(db: Db, address: string): Promise<Subscription | null> {
  const [r] = await db.query<Row>('select address, email, verified_at, prefs, verify_sent_at from email_subscriptions where address = $1', [address]);
  return r ? toSub(r) : null;
}

/**
 * Start (or restart) verification for an address. Returns the raw token for
 * the link; only its hash is stored. Changing the email resets verification.
 */
export async function startVerification(db: Db, address: string, email: string, prefs: EmailPrefs, now = Date.now()): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `insert into email_subscriptions (address, email, verified_at, verify_token_hash, verify_sent_at, prefs, updated_at)
     values ($1, $2, null, $3, $4, $5::jsonb, $4)
     on conflict (address) do update set
       verified_at = case when email_subscriptions.email = excluded.email then email_subscriptions.verified_at else null end,
       email = excluded.email, verify_token_hash = excluded.verify_token_hash, verify_sent_at = excluded.verify_sent_at,
       prefs = excluded.prefs, updated_at = excluded.updated_at`,
    [address, email, hash(token), new Date(now).toISOString(), JSON.stringify(prefs)]);
  return token;
}

/** Mark verified if the token matches and has not expired. Returns the wallet address. */
export async function confirmVerification(db: Db, token: string, now = Date.now()): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [r] = await db.query<{ address: string; verify_sent_at: string | Date }>(
    'select address, verify_sent_at from email_subscriptions where verify_token_hash = $1', [hash(token)]);
  if (!r || now - new Date(r.verify_sent_at).getTime() > VERIFY_TTL_MS) return null;
  await db.query('update email_subscriptions set verified_at = $2, verify_token_hash = null, updated_at = $2 where address = $1', [r.address, new Date(now).toISOString()]);
  return r.address;
}

export async function updatePrefs(db: Db, address: string, prefs: EmailPrefs): Promise<void> {
  await db.query('update email_subscriptions set prefs = $2::jsonb, updated_at = now() where address = $1', [address, JSON.stringify(prefs)]);
}

export async function removeSubscription(db: Db, address: string): Promise<void> {
  await db.query('delete from email_subscriptions where address = $1', [address]);
  await db.query('delete from email_sends where address = $1', [address]);
}

/** Records a send; false when this ref was already sent (so the caller skips it). */
export async function claimSend(db: Db, address: string, ref: string): Promise<boolean> {
  const rows = await db.query<{ ref: string }>(
    'insert into email_sends (address, ref) values ($1, $2) on conflict do nothing returning ref', [address, ref]);
  return rows.length > 0;
}

export async function releaseSend(db: Db, address: string, ref: string): Promise<void> {
  await db.query('delete from email_sends where address = $1 and ref = $2', [address, ref]);
}

export async function verifiedSubscribers(db: Db, pref: keyof EmailPrefs): Promise<Subscription[]> {
  const rows = await db.query<Row>('select address, email, verified_at, prefs, verify_sent_at from email_subscriptions where verified_at is not null');
  return rows.map(toSub).filter((s) => s.prefs[pref]);
}

// ---------- Unsubscribe links (stateless, signed) ----------

function unsubKey(): string {
  const k = process.env.REWARDS_JWT_SECRET?.trim();
  if (!k || k.length < 32) throw new Error('REWARDS_JWT_SECRET is required for email links');
  return k;
}

export function unsubscribeSignature(address: string, scope: 'all' | 'product'): string {
  return createHmac('sha256', unsubKey()).update(`unsubscribe:${scope}:${address.toLowerCase()}`).digest('base64url');
}

export function checkUnsubscribe(address: string, scope: 'all' | 'product', sig: string): boolean {
  const expected = Buffer.from(unsubscribeSignature(address, scope));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function unsubscribeUrl(appUrl: string, address: string, scope: 'all' | 'product'): string {
  // One URL for the link and for one-click List-Unsubscribe: GET shows a
  // confirmation page, POST applies it.
  const u = new URL('/api/email/unsubscribe', appUrl);
  u.searchParams.set('a', address.toLowerCase());
  u.searchParams.set('s', scope);
  u.searchParams.set('sig', unsubscribeSignature(address, scope));
  return u.toString();
}

export async function applyUnsubscribe(db: Db, address: string, scope: 'all' | 'product'): Promise<void> {
  const sub = await getSubscription(db, address);
  if (!sub) return;
  const prefs = scope === 'all' ? { priceAlerts: false, liquidation: false, product: false } : { ...sub.prefs, product: false };
  await updatePrefs(db, address, prefs);
}
