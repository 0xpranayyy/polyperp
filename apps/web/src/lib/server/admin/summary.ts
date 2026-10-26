import 'server-only';
import type { Db } from '../rewards/db';

const parseAddresses = (v: string | undefined) =>
  new Set((v ?? '').split(/[\s,]+/).map((a) => a.trim().toLowerCase()).filter((a) => /^0x[0-9a-f]{40}$/.test(a)));

/** Operators can change the pause switches; they can also view. */
export function operatorAddresses(): Set<string> {
  return parseAddresses(process.env.OPERATOR_ADDRESSES);
}

/** Beta-only operators can manage invite access without gaining platform-wide controls. */
export function betaOperatorAddresses(): Set<string> {
  return parseAddresses(process.env.BETA_OPERATOR_ADDRESSES);
}

/** Wallets allowed to view the dashboard: ADMIN_ADDRESSES plus operators. */
export function adminAddresses(): Set<string> {
  return new Set([...parseAddresses(process.env.ADMIN_ADDRESSES), ...operatorAddresses(), ...betaOperatorAddresses()]);
}

export type AdminRole = 'operator' | 'viewer';
export function roleOf(address: string): AdminRole | null {
  const a = address.toLowerCase();
  if (operatorAddresses().has(a)) return 'operator';
  return adminAddresses().has(a) ? 'viewer' : null;
}

/** Which pieces of configuration are present. Booleans only; never values. */
export function configChecklist(): { key: string; label: string; ok: boolean }[] {
  const has = (k: string) => !!process.env[k]?.trim();
  return [
    { key: 'privy', label: 'Privy app id', ok: has('NEXT_PUBLIC_PRIVY_APP_ID') },
    { key: 'builder', label: 'Builder credentials (all three)', ok: has('POLY_BUILDER_API_KEY') && has('POLY_BUILDER_SECRET') && has('POLY_BUILDER_PASSPHRASE') },
    { key: 'builder-fee', label: 'Perps builder fee settings (address + rate; switch is separate)', ok: has('PERPS_BUILDER_ADDRESS') && has('PERPS_BUILDER_FEE_RATE') },
    { key: 'session', label: 'Session secret (32+ characters)', ok: (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32 },
    { key: 'db', label: 'Database', ok: has('DATABASE_URL') && !process.env.DATABASE_URL!.startsWith('pglite:') },
    { key: 'redis', label: 'Shared rate limits (Upstash)', ok: (has('UPSTASH_REDIS_REST_URL') && has('UPSTASH_REDIS_REST_TOKEN')) || (has('KV_REST_API_URL') && has('KV_REST_API_TOKEN')) },
    { key: 'edge', label: 'Instant pause switches (Edge Config)', ok: has('EDGE_CONFIG') },
    { key: 'geo', label: 'Blocked jurisdictions list', ok: has('GEO_BLOCKED_COUNTRIES') },
    { key: 'sentry', label: 'Error reporting (Sentry DSN)', ok: has('SENTRY_DSN') || has('NEXT_PUBLIC_SENTRY_DSN') },
    { key: 'backups', label: 'Backup status (BACKUP_STATUS_URL + token)', ok: has('BACKUP_STATUS_URL') && has('BACKUP_STATUS_TOKEN') },
    { key: 'sentry-read', label: 'Error dashboard (Sentry read token)', ok: has('SENTRY_READ_TOKEN') || (process.env.SENTRY_AUTH_TOKEN?.trim().startsWith('sntryu_') ?? false) },
  ];
}

export interface DbStats {
  rewardsAccounts: number;
  newAccounts7d: number;
  activeTraders7d: number;
  reportedVolume7d: number;
  syncWallets: number;
}

export async function dbStats(db: Db): Promise<DbStats> {
  const [acc] = await db.query<{ total: string | number; recent: string | number }>(
    "select count(*) as total, count(*) filter (where joined_at > now() - interval '7 days') as recent from rewards_accounts");
  const [fills] = await db.query<{ traders: string | number; volume: string | number | null }>(
    `select count(distinct address) as traders, coalesce(sum(notional_usd), 0) as volume
     from activity_events where source = 'browser_reported' and type = 'order_filled'
       and at > now() - interval '7 days' and at <= now()`);
  const [sync] = await db.query<{ wallets: string | number }>('select count(distinct address) as wallets from user_prefs');
  return {
    rewardsAccounts: Number(acc.total),
    newAccounts7d: Number(acc.recent),
    activeTraders7d: Number(fills.traders),
    reportedVolume7d: Number(fills.volume ?? 0),
    syncWallets: Number(sync.wallets),
  };
}
