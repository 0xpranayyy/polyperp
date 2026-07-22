'use client';

import { loadSettings } from '@/lib/settings-store';
import { getFeatureFlags } from '@/lib/feature-flags';

export async function ensureNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

export function notifyBrowser(title: string, body: string, wallet?: string | null) {
  if (!getFeatureFlags().browserNotifications) return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const settings = loadSettings(wallet);
  if (!settings.notifications.fillNotifications && !settings.notifications.liquidationWarnings) return;
  try {
    new Notification(title, { body, silent: false });
  } catch {
    /* ignore */
  }
}
