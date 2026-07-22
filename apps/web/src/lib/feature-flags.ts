'use client';

export type FeatureFlags = {
  staging: boolean;
  advancedOrders: boolean;
  multiAccount: boolean;
  auditTrail: boolean;
  browserNotifications: boolean;
  csvExport: boolean;
};

const envFlag = (key: string, fallback: boolean) => {
  const v = process.env[key];
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  return fallback;
};

/** Runtime feature flags — override via NEXT_PUBLIC_FF_* or staging mode. */
export function getFeatureFlags(): FeatureFlags {
  const staging = envFlag('NEXT_PUBLIC_STAGING', false)
    || process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview';

  return {
    staging,
    advancedOrders: envFlag('NEXT_PUBLIC_FF_ADVANCED_ORDERS', true),
    multiAccount: envFlag('NEXT_PUBLIC_FF_MULTI_ACCOUNT', true),
    auditTrail: envFlag('NEXT_PUBLIC_FF_AUDIT_TRAIL', true),
    browserNotifications: envFlag('NEXT_PUBLIC_FF_BROWSER_NOTIFICATIONS', true),
    csvExport: envFlag('NEXT_PUBLIC_FF_CSV_EXPORT', true),
  };
}

export const APP_ENV = process.env.NEXT_PUBLIC_STAGING === 'true'
  ? 'staging'
  : (process.env.NODE_ENV === 'production' ? 'production' : 'development');
