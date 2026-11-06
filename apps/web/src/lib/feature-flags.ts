'use client';

export type FeatureFlags = {
  staging: boolean;
  advancedOrders: boolean;
  multiAccount: boolean;
  auditTrail: boolean;
  browserNotifications: boolean;
  csvExport: boolean;
  rewards: boolean;
  cardOnramp: boolean;
  analytics: boolean;
  marketsV3: boolean;
};

// Values must be passed as static `process.env.NEXT_PUBLIC_*` reads: Next.js
// only inlines those into client bundles, so `process.env[key]` is always
// undefined in the browser.
const envFlag = (v: string | undefined, fallback: boolean) => {
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  return fallback;
};

/** Runtime feature flags — override via NEXT_PUBLIC_FF_* or staging mode. */
export function getFeatureFlags(): FeatureFlags {
  const staging = envFlag(process.env.NEXT_PUBLIC_STAGING, false)
    || process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview';

  return {
    staging,
    advancedOrders: envFlag(process.env.NEXT_PUBLIC_FF_ADVANCED_ORDERS, true),
    multiAccount: envFlag(process.env.NEXT_PUBLIC_FF_MULTI_ACCOUNT, true),
    auditTrail: envFlag(process.env.NEXT_PUBLIC_FF_AUDIT_TRAIL, true),
    browserNotifications: envFlag(process.env.NEXT_PUBLIC_FF_BROWSER_NOTIFICATIONS, true),
    csvExport: envFlag(process.env.NEXT_PUBLIC_FF_CSV_EXPORT, true),
    // Off until the server side (DATABASE_URL, REWARDS_*) is provisioned.
    rewards: envFlag(process.env.NEXT_PUBLIC_FF_REWARDS, false),
    // Needs funding (MoonPay or Coinbase) enabled in the Privy dashboard.
    cardOnramp: envFlag(process.env.NEXT_PUBLIC_FF_CARD_ONRAMP, false),
    // Cookieless Vercel Web Analytics; the privacy policy describes it when on.
    analytics: envFlag(process.env.NEXT_PUBLIC_FF_ANALYTICS, false),
    marketsV3: envFlag(process.env.NEXT_PUBLIC_FF_MARKETS_V3, false),
  };
}

export const APP_ENV = process.env.NEXT_PUBLIC_STAGING === 'true'
  ? 'staging'
  : (process.env.NODE_ENV === 'production' ? 'production' : 'development');
