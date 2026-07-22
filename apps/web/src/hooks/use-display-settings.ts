'use client';

import { useEffect, useState } from 'react';
import { useStore } from '@/lib/store';
import { DEFAULT_SETTINGS, loadSettings } from '@/lib/settings-store';

export function useUserSettings() {
  const token = useStore((s) => s.token);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);

  useEffect(() => {
    setSettings(loadSettings(token));
    const refresh = () => setSettings(loadSettings(token));
    window.addEventListener('perpsx:settings', refresh);
    return () => window.removeEventListener('perpsx:settings', refresh);
  }, [token]);

  return settings;
}

export function useDisplaySettings() {
  const settings = useUserSettings();
  const chartInterval = settings.trading.chartInterval;
  const iv = chartInterval === '15m' || chartInterval === '1h' || chartInterval === '4h' || chartInterval === '1d'
    ? chartInterval
    : '1h';

  return {
    compact: settings.display.compactMode,
    chartInterval: iv as '15m' | '1h' | '4h' | '1d',
    showPnlInHeader: settings.trading.showPnlInHeader,
  };
}
