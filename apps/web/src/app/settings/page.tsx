'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, Tabs } from '@/components/ui/card';
import type { UserSettings } from '@polyperp/shared';
import { getFeatureFlags, APP_ENV } from '@/lib/feature-flags';
import {
  listAccounts,
  setAccountLabel,
  setAccountRole,
  removeAccount,
  type AccountProfile,
  type AccountRole,
} from '@/lib/accounts';
import { listAudit, clearAudit, logAudit, type AuditEntry } from '@/lib/audit-log';
import { ensureNotificationPermission } from '@/lib/browser-notify';
import { pushToast } from '@/lib/toast-store';
import { downloadCsv } from '@/lib/csv';

export default function SettingsPage() {
  const router = useRouter();
  const { token, user } = useStore();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [tab, setTab] = useState('trading');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [accounts, setAccounts] = useState<AccountProfile[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const flags = getFeatureFlags();

  useEffect(() => {
    if (!token) { router.push('/auth/login'); return; }
    api.getSettings(token).then(setSettings);
    setAccounts(listAccounts());
    setAudit(listAudit(token));
  }, [token, router]);

  const save = async () => {
    if (!token || !settings) return;
    setSaving(true);
    await api.updateSettings(token, settings);
    logAudit('settings.update', 'Saved preferences', { wallet: token });
    setAudit(listAudit(token));
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  if (!settings) return <div className="p-8 text-text-muted">Loading...</div>;

  const Toggle = ({ label, desc, checked, onChange }: { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) => (
    <label className="flex items-center justify-between py-3 border-b border-border last:border-0 cursor-pointer">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-text-dim mt-0.5">{desc}</p>
      </div>
      <button type="button" onClick={() => onChange(!checked)} className={`w-10 h-6 rounded-full transition-colors ${checked ? 'bg-white' : 'bg-surface-3'}`}>
        <div className={`w-4 h-4 rounded-full transition-transform mx-1 ${checked ? 'translate-x-4 bg-black' : 'bg-text-muted'}`} />
      </button>
    </label>
  );

  const tabs = [
    { id: 'trading', label: 'Trading' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'display', label: 'Display' },
    ...(flags.multiAccount ? [{ id: 'accounts', label: 'Accounts' }] : []),
    ...(flags.auditTrail ? [{ id: 'audit', label: 'Audit' }] : []),
  ];

  return (
    <div className="max-w-[640px] mx-auto px-4 py-8 animate-fade-in pb-24 md:pb-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-semibold">Settings</h1>
          <p className="text-[10px] uppercase tracking-wider text-text-dim mt-1">Env · {APP_ENV}{flags.staging ? ' (staging)' : ''}</p>
        </div>
        <Button onClick={() => void save()} disabled={saving} size="sm">{saved ? 'Saved!' : saving ? 'Saving...' : 'Save'}</Button>
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      <Card className="mt-4">
        {tab === 'trading' && (
          <div>
            <div className="mb-4">
              <label className="text-xs text-text-dim">Default leverage</label>
              <input type="range" min={1} max={20} value={settings.defaultLeverage} onChange={(e) => setSettings({ ...settings, defaultLeverage: Number(e.target.value) })} className="w-full mt-2" />
              <p className="text-sm text-right tabular-nums">{settings.defaultLeverage}x</p>
            </div>
            <Tabs tabs={[{ id: 'isolated', label: 'Isolated' }, { id: 'cross', label: 'Cross' }]} active={settings.defaultMarginMode} onChange={(m) => setSettings({ ...settings, defaultMarginMode: m as 'isolated' | 'cross' })} />
            <Toggle label="Confirm orders" desc="Show confirmation before placing orders" checked={settings.trading.confirmOrders} onChange={(v) => setSettings({ ...settings, trading: { ...settings.trading, confirmOrders: v } })} />
            <Toggle label="Show PnL in header" desc="Display unrealized PnL in navigation" checked={settings.trading.showPnlInHeader} onChange={(v) => setSettings({ ...settings, trading: { ...settings.trading, showPnlInHeader: v } })} />
          </div>
        )}
        {tab === 'notifications' && (
          <div>
            <Toggle label="Price alerts" desc="Notify when price targets are hit" checked={settings.notifications.priceAlerts} onChange={(v) => setSettings({ ...settings, notifications: { ...settings.notifications, priceAlerts: v } })} />
            <Toggle label="Liquidation warnings" desc="Alert when approaching liquidation" checked={settings.notifications.liquidationWarnings} onChange={(v) => setSettings({ ...settings, notifications: { ...settings.notifications, liquidationWarnings: v } })} />
            <Toggle label="Fill notifications" desc="Notify on order fills" checked={settings.notifications.fillNotifications} onChange={(v) => setSettings({ ...settings, notifications: { ...settings.notifications, fillNotifications: v } })} />
            <Toggle label="Funding reminders" desc="Remind before funding payments" checked={settings.notifications.fundingReminders} onChange={(v) => setSettings({ ...settings, notifications: { ...settings.notifications, fundingReminders: v } })} />
            {flags.browserNotifications && (
              <div className="pt-4">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    const ok = await ensureNotificationPermission();
                    pushToast(ok ? 'Browser notifications enabled' : 'Permission denied or unavailable', ok ? 'success' : 'error');
                  }}
                >
                  Enable browser notifications
                </Button>
              </div>
            )}
          </div>
        )}
        {tab === 'display' && (
          <div>
            <Toggle label="Compact mode" desc="Reduce spacing in tables and panels" checked={settings.display.compactMode} onChange={(v) => setSettings({ ...settings, display: { ...settings.display, compactMode: v } })} />
            <Toggle label="Funding overlay on chart" desc="Show funding rate on price chart" checked={settings.display.showFundingOverlay} onChange={(v) => setSettings({ ...settings, display: { ...settings.display, showFundingOverlay: v } })} />
          </div>
        )}
        {tab === 'accounts' && flags.multiAccount && (
          <div className="space-y-3">
            <p className="text-xs text-text-dim mb-2">
              Local profiles for wallets used on this device. <strong className="text-text-muted">Viewer</strong> blocks placing orders; <strong className="text-text-muted">Trader</strong> is full access.
              Current: {user?.walletAddress?.slice(0, 10)}…
            </p>
            {accounts.length === 0 ? (
              <p className="text-sm text-text-muted py-6 text-center">Connect a wallet to create a profile</p>
            ) : accounts.map((a) => (
              <div key={a.address} className="flex flex-col sm:flex-row sm:items-center gap-2 py-3 border-b border-border last:border-0">
                <div className="flex-1 min-w-0">
                  <input
                    className="w-full bg-surface-2 border border-border rounded-lg px-2 py-1.5 text-sm"
                    value={a.label}
                    onChange={(e) => {
                      setAccountLabel(a.address, e.target.value);
                      setAccounts(listAccounts());
                    }}
                  />
                  <p className="text-[10px] text-text-dim font-mono mt-1 truncate">{a.address}</p>
                </div>
                <select
                  className="bg-surface-2 border border-border rounded-lg px-2 py-1.5 text-sm"
                  value={a.role}
                  onChange={(e) => {
                    setAccountRole(a.address, e.target.value as AccountRole);
                    setAccounts(listAccounts());
                  }}
                >
                  <option value="trader">Trader</option>
                  <option value="viewer">Viewer</option>
                </select>
                <Button variant="ghost" size="sm" onClick={() => { removeAccount(a.address); setAccounts(listAccounts()); }}>Remove</Button>
              </div>
            ))}
          </div>
        )}
        {tab === 'audit' && flags.auditTrail && (
          <div>
            <div className="flex justify-between items-center mb-3">
              <p className="text-xs text-text-dim">Local action log (this browser)</p>
              <div className="flex gap-2">
                {flags.csvExport && audit.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => downloadCsv(
                      `perpsx-audit-${new Date().toISOString().slice(0, 10)}.csv`,
                      ['ts', 'action', 'detail', 'ok'],
                      audit.map((e) => [e.ts, e.action, e.detail, e.ok]),
                    )}
                  >
                    Export
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => { clearAudit(token); setAudit([]); }}>Clear</Button>
              </div>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-border">
              {audit.length === 0 ? (
                <p className="text-sm text-text-muted py-8 text-center">No actions logged yet</p>
              ) : audit.map((e) => (
                <div key={e.id} className="py-2.5 flex justify-between gap-3 text-xs">
                  <div>
                    <p className={clsx('font-medium', e.ok ? 'text-white' : 'text-red')}>{e.action}</p>
                    <p className="text-text-dim mt-0.5">{e.detail}</p>
                  </div>
                  <p className="text-text-dim shrink-0 tabular-nums">{new Date(e.ts).toLocaleString()}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
