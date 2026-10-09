'use client';

import { useEffect, useState, useCallback } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { ChevronDown, User, Wallet } from 'lucide-react';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { useStore } from '@/lib/store';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '@/lib/settings-store';
import { Button } from '@/components/ui';
import { Card, PanelTabs, Tabs } from '@/components/ui';
import type { UserSettings } from '@polyperp/shared';
import { getFeatureFlags } from '@/lib/feature-flags';
import {
  listAccounts,
  setAccountRole,
  getAccountRole,
  type AccountRole,
} from '@/lib/accounts';
import { listAudit, clearAudit, logAudit, type AuditEntry } from '@/lib/audit-log';
import { ensureNotificationPermission } from '@/lib/browser-notify';
import { pushToast } from '@/lib/toast-store';
import { downloadCsv } from '@/lib/csv';
import { WalletConnectButton } from '@/components/wallet-connect-button';
import { getSentryConsent, setSentryConsent, clearPerpsxBrowserData } from '@/lib/privacy';
import { SHORTCUT_GROUPS } from '@/lib/shortcuts';
import { rewardsApi, useRewardsStore } from '@/lib/rewards-client';

/** Leave Rewards: deletes the server-side rewards rows for the signed-in address. Two clicks to confirm. */
function LeaveRewards() {
  const status = useRewardsStore((st) => st.status);
  const reset = useRewardsStore((st) => st.reset);
  const refresh = useRewardsStore((st) => st.refresh);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { void refresh(); }, [refresh]);
  const [busy, setBusy] = useState(false);
  if (status === 'unknown' || status === 'loading') {
    return <p className="text-xs text-text-dim" aria-live="polite">Checking Rewards status…</p>;
  }
  if (status !== 'joined') {
    return <p className="text-xs text-text-dim">You have not joined Rewards on this browser. <Link href="/rewards" className="underline hover:text-white">Learn about Rewards</Link>.</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant={confirming ? 'danger' : 'secondary'} size="sm" loading={busy} onClick={() => {
        if (!confirming) { setConfirming(true); return; }
        void (async () => {
          setBusy(true);
          try {
            await rewardsApi.leave();
            reset();
            pushToast('You left Rewards. Your points and reported fills were deleted.', 'success');
          } catch {
            pushToast('Could not leave Rewards. Try again.', 'error');
          } finally {
            setBusy(false);
            setConfirming(false);
          }
        })();
      }}>{confirming ? 'Delete points and leave' : 'Leave Rewards'}</Button>
      {confirming && <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>Cancel</Button>}
    </div>
  );
}

function SettingSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="py-5 first:pt-0 last:pb-0 border-b border-border last:border-0">
      <h2 className="text-label font-semibold uppercase tracking-wider text-text-muted mb-3.5">{title}</h2>
      {children}
    </section>
  );
}

function SettingToggle({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {desc && <p className="text-xs text-text-dim mt-0.5">{desc}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={clsx(
          'relative w-11 h-6 rounded-full transition-colors shrink-0 focus-ring',
          checked ? 'bg-brand' : 'bg-surface-3',
        )}
      >
        <span
          className={clsx(
            'absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform shadow-sm',
            checked ? 'translate-x-5 bg-black' : 'translate-x-0 bg-text-muted',
          )}
        />
      </button>
    </div>
  );
}

const CHART_INTERVALS = [
  { id: '15m', label: '15m' },
  { id: '1h', label: '1H' },
  { id: '4h', label: '4H' },
  { id: '1d', label: '1D' },
] as const;

export default function SettingsPage() {
  const { token, user } = useStore();
  const { address } = usePolymarketWalletClient();
  const [settings, setSettings] = useState<UserSettings>(() =>
    typeof window !== 'undefined' ? loadSettings(token) : DEFAULT_SETTINGS,
  );
  const [tab, setTab] = useState('trading');
  const [savedFlash, setSavedFlash] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [sentryConsent, setSentryConsentState] = useState(false);
  useEffect(() => setSentryConsentState(getSentryConsent()), []);
  const flags = getFeatureFlags();

  useEffect(() => {
    setSettings(loadSettings(token));
    setAudit(listAudit(token));
  }, [token]);

  const persist = useCallback((updater: UserSettings | ((prev: UserSettings) => UserSettings)) => {
    setSettings((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveSettings(next, token);
      logAudit('settings.update', 'Updated preferences', { wallet: token });
      setAudit(listAudit(token));
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
      return next;
    });
  }, [token]);

  const patch = useCallback((partial: Partial<UserSettings>) => {
    persist((prev) => ({ ...prev, ...partial }));
  }, [persist]);

  const patchTrading = useCallback((partial: Partial<UserSettings['trading']>) => {
    persist((prev) => ({ ...prev, trading: { ...prev.trading, ...partial } }));
  }, [persist]);

  const patchNotifications = useCallback((partial: Partial<UserSettings['notifications']>) => {
    persist((prev) => ({ ...prev, notifications: { ...prev.notifications, ...partial } }));
  }, [persist]);

  const patchDisplay = useCallback((partial: Partial<UserSettings['display']>) => {
    persist((prev) => ({ ...prev, display: { ...prev.display, ...partial } }));
  }, [persist]);

  const resetDefaults = () => {
    persist(DEFAULT_SETTINGS);
    pushToast('Reset to defaults', 'success');
  };

  const walletRole = address ? getAccountRole(address) : 'trader';
  const accounts = listAccounts();

  const tabs = [
    { id: 'trading', label: 'Trading' },
    { id: 'alerts', label: 'Alerts' },
    { id: 'display', label: 'Display' },
    { id: 'shortcuts', label: 'Shortcuts' },
    { id: 'privacy', label: 'Privacy' },
    ...(token && flags.multiAccount ? [{ id: 'wallet', label: 'Wallet' }] : []),
  ];

  return (
    <div className="max-w-[640px] mx-auto px-4 py-6 sm:py-8 pb-24 md:pb-8">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-semibold">Settings</h1>
          <p className={clsx('text-xs mt-1 transition-opacity', savedFlash ? 'text-green opacity-100' : 'text-transparent')}>
            Saved
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={resetDefaults}>
          Reset
        </Button>
      </div>

      {!token ? (
        <Card className="mb-4 gradient-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-surface-3 border border-border flex items-center justify-center shrink-0">
              <Wallet aria-hidden="true" size={16} className="text-text-dim" />
            </div>
            <div>
              <p className="text-sm font-medium">Not connected</p>
              <p className="text-xs text-text-dim mt-0.5">Preferences save locally. Connect for wallet roles.</p>
            </div>
          </div>
          <WalletConnectButton />
        </Card>
      ) : user && (
        <Link
          href="/profile"
          className="mb-4 flex items-center gap-3 p-3 rounded-xl border border-border bg-surface hover:bg-surface-2 transition-colors"
        >
          <div className="w-9 h-9 rounded-full bg-surface-3 border border-border flex items-center justify-center text-micro font-bold shrink-0">
            {user.displayName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate">{user.displayName}</p>
            <p className="text-xs text-text-dim font-mono truncate">{user.walletAddress}</p>
          </div>
          <User aria-hidden="true" size={16} className="text-text-dim shrink-0" />
        </Link>
      )}

      <Card padding={false} className="overflow-hidden">
        <PanelTabs tabs={tabs} active={tab} onChange={setTab} />

        <div className="px-4 pb-4">
          {tab === 'trading' && (
            <>
              <SettingSection title="Defaults">
                <div className="mb-4">
                  <div className="flex justify-between text-sm mb-2">
                    <span className="text-text-muted">Leverage</span>
                    <span className="font-medium tabular-nums">{settings.defaultLeverage}x</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={20}
                    value={settings.defaultLeverage}
                    onChange={(e) => patch({ defaultLeverage: Number(e.target.value) })}
                    aria-label="Default leverage"
                    className="w-full"
                  />
                  <div className="flex justify-between text-micro text-text-dim mt-1">
                    <span>1x</span>
                    <span>20x</span>
                  </div>
                </div>
                <div>
                  <p className="text-xs text-text-dim mb-2">Margin mode</p>
                  <Tabs
                    tabs={[{ id: 'isolated', label: 'Isolated' }, { id: 'cross', label: 'Cross' }]}
                    active={settings.defaultMarginMode}
                    onChange={(m) => patch({ defaultMarginMode: m as 'isolated' | 'cross' })}
                  />
                </div>
              </SettingSection>

              <SettingSection title="Orders">
                <SettingToggle
                  label="Confirm before submit"
                  desc="Review order details in a dialog"
                  checked={settings.trading.confirmOrders}
                  onChange={(v) => patchTrading({ confirmOrders: v })}
                />
              </SettingSection>
            </>
          )}

          {tab === 'alerts' && (
            <SettingSection title="Notifications">
              <SettingToggle
                label="Price alerts"
                checked={settings.notifications.priceAlerts}
                onChange={(v) => patchNotifications({ priceAlerts: v })}
              />
              <SettingToggle
                label="Liquidation warnings"
                checked={settings.notifications.liquidationWarnings}
                onChange={(v) => patchNotifications({ liquidationWarnings: v })}
              />
              <SettingToggle
                label="Fill notifications"
                checked={settings.notifications.fillNotifications}
                onChange={(v) => patchNotifications({ fillNotifications: v })}
              />
              <SettingToggle
                label="Funding reminders"
                checked={settings.notifications.fundingReminders}
                onChange={(v) => patchNotifications({ fundingReminders: v })}
              />
              {flags.browserNotifications && (
                <div className="pt-3 mt-2 border-t border-border">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={async () => {
                      const ok = await ensureNotificationPermission();
                      pushToast(
                        ok ? 'Notifications enabled' : 'Permission denied',
                        ok ? 'success' : 'error',
                      );
                    }}
                  >
                    Enable browser notifications
                  </Button>
                </div>
              )}
            </SettingSection>
          )}

          {tab === 'shortcuts' && (
            <div className="space-y-6 pt-4">
              {SHORTCUT_GROUPS.map((group) => (
                <section key={group.title}>
                  <h2 className="text-xs font-semibold text-white mb-2">{group.title}{group.scope ? ` · ${group.scope}` : ''}</h2>
                  <ul className="space-y-2">
                    {group.shortcuts.map((shortcut) => (
                      <li key={shortcut.description} className="flex items-center justify-between gap-4 text-xs">
                        <span className="text-text-muted">{shortcut.description}</span>
                        <span className="shrink-0 font-mono text-text-dim">{shortcut.keys.join(' / ')}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}

          {tab === 'privacy' && (
            <div className="pt-4 space-y-6">
              <SettingSection title="Optional diagnostics">
                <p className="text-xs leading-relaxed text-text-muted mb-3">Allow Sentry to receive scrubbed browser error reports to help diagnose failures. This is off until you opt in. No product analytics are used.</p>
                <SettingToggle
                  label="Share diagnostic error reports"
                  desc="You can revoke this choice at any time."
                  checked={sentryConsent}
                  onChange={(accepted) => { setSentryConsent(accepted); setSentryConsentState(accepted); }}
                />
              </SettingSection>
              <SettingSection title="Stored on this device">
                <p className="text-xs leading-relaxed text-text-muted mb-3">PerpsX keeps preferences, account labels and roles, a capped audit log, app session state, Polymarket trading-session credentials, and temporary order identifiers in browser storage. Clearing this data signs you out and removes saved settings and local records.</p>
                <Button variant="secondary" size="sm" onClick={() => {
                  void (async () => {
                    const { revoked } = await clearPerpsxBrowserData();
                    setSentryConsentState(false);
                    useStore.setState({ token: null, user: null, wallet: null, positions: [], recentFills: [], pendingOrders: [] });
                    useRewardsStore.getState().reset();
                    setAudit([]);
                    setSettings(DEFAULT_SETTINGS);
                    // Say which actually happened. Local data always goes; the
                    // credential can only be revoked at Polymarket while a
                    // session is open, and claiming otherwise would leave a
                    // user believing a shared machine is safe when it is not.
                    pushToast(
                      revoked
                        ? 'PerpsX data cleared and your trading session was revoked'
                        : 'PerpsX data cleared from this browser. Any existing trading session stays valid at Polymarket until it expires.',
                      revoked ? 'success' : 'info',
                    );
                  })();
                }}>Clear PerpsX data</Button>
              </SettingSection>
              {getFeatureFlags().rewards && (
                <SettingSection title="Rewards">
                  <p className="text-xs leading-relaxed text-text-muted mb-3">Rewards stores your wallet address, reported fills and points history on a PerpsX server. Leaving deletes that data and cannot be undone.</p>
                  <LeaveRewards />
                </SettingSection>
              )}
              <p className="text-xs text-text-dim">See the <Link href="/legal/privacy" className="underline hover:text-white">Privacy Policy</Link> and <Link href="/legal/cookies" className="underline hover:text-white">Cookie &amp; Storage Policy</Link>.</p>
            </div>
          )}

          {tab === 'display' && (
            <>
              <SettingSection title="Layout">
                <SettingToggle
                  label="Compact mode"
                  desc="Tighter spacing on the trade page"
                  checked={settings.display.compactMode}
                  onChange={(v) => patchDisplay({ compactMode: v })}
                />
                <SettingToggle
                  label="PnL in header"
                  desc="Show unrealized PnL when connected"
                  checked={settings.trading.showPnlInHeader}
                  onChange={(v) => patchTrading({ showPnlInHeader: v })}
                />
              </SettingSection>

              <SettingSection title="Chart">
                <p className="text-xs text-text-dim mb-2">Default interval</p>
                <Tabs
                  tabs={[...CHART_INTERVALS]}
                  active={
                    CHART_INTERVALS.some((c) => c.id === settings.trading.chartInterval)
                      ? settings.trading.chartInterval
                      : '1h'
                  }
                  onChange={(id) => patchTrading({ chartInterval: id })}
                />
              </SettingSection>
            </>
          )}

          {tab === 'wallet' && token && flags.multiAccount && address && (
            <SettingSection title="Account role">
              <p className="text-xs text-text-dim mb-3">
                Viewer cannot place orders. Trader has full access.
              </p>
              <Tabs
                tabs={[{ id: 'trader', label: 'Trader' }, { id: 'viewer', label: 'Viewer' }]}
                active={walletRole}
                onChange={(role) => {
                  setAccountRole(address, role as AccountRole);
                  pushToast(`Role set to ${role}`, 'success');
                }}
              />
              {accounts.length > 1 && (
                <div className="mt-4 pt-4 border-t border-border">
                  <p className="text-label font-semibold uppercase tracking-wider text-text-muted mb-2">Recent wallets</p>
                  <div className="space-y-2">
                    {accounts.slice(0, 5).map((a) => (
                      <div key={a.address} className="flex items-center justify-between gap-2 text-xs py-1.5">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{a.label}</p>
                          <p className="text-text-dim font-mono truncate">{a.address.slice(0, 10)}…</p>
                        </div>
                        <span className="text-text-dim capitalize shrink-0">{a.role}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </SettingSection>
          )}
        </div>
      </Card>

      {flags.auditTrail && (
        <Card className="mt-4" padding={false}>
          <button
            type="button"
            onClick={() => setAuditOpen(!auditOpen)}
            className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium hover:bg-surface-2/50 transition-colors"
          >
            Activity log
            <ChevronDown aria-hidden="true" size={16} className={clsx('text-text-dim transition-transform', auditOpen && 'rotate-180')} />
          </button>
          {auditOpen && (
            <div className="px-4 pb-4 border-t border-border">
              <div className="flex justify-end gap-2 py-3">
                {flags.csvExport && audit.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => downloadCsv(
                      `perpsx-activity-${new Date().toISOString().slice(0, 10)}.csv`,
                      ['time', 'action', 'detail'],
                      audit.map((e) => [new Date(e.ts).toISOString(), e.action, e.detail]),
                    )}
                  >
                    Export
                  </Button>
                )}
                {audit.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => { clearAudit(token); setAudit([]); }}>
                    Clear
                  </Button>
                )}
              </div>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-border divide-y divide-border">
                {audit.length === 0 ? (
                  <p className="text-sm text-text-muted py-8 text-center">No activity yet — account events will appear here.</p>
                ) : audit.map((e) => (
                  <div key={e.id} className="px-3 py-2.5 flex justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className={clsx('font-medium', e.ok ? 'text-white' : 'text-red')}>{e.action}</p>
                      {e.detail && <p className="text-text-dim mt-0.5 truncate">{e.detail}</p>}
                    </div>
                    <p className="text-text-dim shrink-0 tabular-nums">
                      {new Date(e.ts).toLocaleDateString()}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      <div className="mt-8 flex flex-wrap gap-4 text-xs text-text-dim">
        <Link href="/legal/terms" className="hover:text-white transition-colors">Terms</Link>
        <Link href="/legal/privacy" className="hover:text-white transition-colors">Privacy</Link>
      </div>
    </div>
  );
}
