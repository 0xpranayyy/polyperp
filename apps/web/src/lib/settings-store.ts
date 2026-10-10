'use client';

import type { UserSettings } from '@polyperp/shared';

const STORAGE_KEY = 'perpsx:settings';

export const DEFAULT_SETTINGS: UserSettings = {
  defaultLeverage: 5,
  defaultMarginMode: 'isolated',
  notifications: {
    priceAlerts: true,
    liquidationWarnings: true,
    fillNotifications: true,
    fundingReminders: false,
    sounds: true,
  },
  trading: {
    confirmOrders: true,
    maxSlippagePct: 1,
    autoCancel: false,
    showPnlInHeader: true,
    chartInterval: '1h',
  },
  display: {
    compactMode: false,
    showFundingOverlay: true,
  },
};

function deepMergeSettings(base: UserSettings, patch: Partial<UserSettings>): UserSettings {
  return {
    ...base,
    ...patch,
    notifications: { ...base.notifications, ...patch.notifications },
    trading: { ...base.trading, ...patch.trading },
    display: { ...base.display, ...patch.display },
  };
}

export function loadSettings(wallet?: string | null): UserSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as { wallet?: string; settings: Partial<UserSettings> };
    if (wallet && parsed.wallet && parsed.wallet.toLowerCase() !== wallet.toLowerCase()) {
      return DEFAULT_SETTINGS;
    }
    return deepMergeSettings(DEFAULT_SETTINGS, parsed.settings ?? {});
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: UserSettings, wallet?: string | null): UserSettings {
  if (typeof window === 'undefined') return settings;
  const merged = deepMergeSettings(DEFAULT_SETTINGS, settings);
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ wallet: wallet?.toLowerCase() ?? null, settings: merged }),
  );
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('perpsx:settings'));
  }
  return merged;
}
