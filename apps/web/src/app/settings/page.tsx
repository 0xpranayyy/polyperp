'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { Check, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { useAutoCancelState } from '@/components/auto-cancel-guard';
import { api } from '@/lib/api';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '@/lib/settings-store';
import { Button, Card, PageHeader, SectionHeading, Tabs } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { AddressAvatar } from '@/components/account-menu';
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
import { BuilderFeeSettingsSection } from '@/components/builder-fee-settings';
import { SHORTCUT_GROUPS } from '@/lib/shortcuts';
import { rewardsApi, useRewardsStore } from '@/lib/rewards-client';
import { CloudSyncSettings } from '@/components/cloud-sync-settings';
import { EmailSettings } from '@/components/email-settings';
import { ServerDataSettings } from '@/components/server-data-settings';
import { TradingSessionsSettings } from '@/components/trading-sessions-settings';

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
    <section className="border-b border-border py-6 first:pt-0 last:border-0 last:pb-0">
      <SectionHeading title={title} />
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
    <div className="flex items-center justify-between gap-4 border-b border-white/[0.055] py-3 last:border-0 last:pb-0">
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
          'hit-44 relative w-11 h-6 rounded-full transition-colors shrink-0 focus-ring',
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
  { id: '1m', label: '1m' },
  { id: '5m', label: '5m' },
  { id: '15m', label: '15m' },
  { id: '1h', label: '1H' },
  { id: '4h', label: '4H' },
  { id: '1d', label: '1D' },
] as const;

function AutoCancelStatusLine({ enabled }: { enabled: boolean }) {
  const armed = useAutoCancelState((s) => s.armed);
  const error = useAutoCancelState((s) => s.error);
  const [status, setStatus] = useState<{ triggered: number; dailyLimit: number } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    api.autoCancelStatus().then((st) => setStatus({ triggered: st.triggered, dailyLimit: st.dailyLimit })).catch(() => setStatus(null));
  }, [enabled, armed]);
  if (!enabled) return null;
  return (
    <p className="px-1 pb-1 text-xs text-text-dim" aria-live="polite">
      {error ? <span className="text-amber-300">{error}</span> : armed ? 'Armed. Renewing every 20 seconds.' : 'Arms when your trading session is active.'}
      {status && <> · Fired {status.triggered} of {status.dailyLimit} times today</>}
    </p>
  );
}

export default function SettingsPage() {
  const { token, user } = useStore(useShallow((s) => ({ token: s.token, user: s.user })));
  const { address } = usePolymarketWalletClient();
  const [settings, setSettings] = useState<UserSettings>(() =>
    typeof window !== 'undefined' ? loadSettings(token) : DEFAULT_SETTINGS,
  );
  const [tab, setTab] = useState('trading');
  const [savedFlash, setSavedFlash] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [sentryConsent, setSentryConsentState] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get('tab');
    if (requestedTab === 'privacy') setTab('privacy');
  }, []);
  useEffect(() => setSentryConsentState(getSentryConsent()), []);
  const flags = getFeatureFlags();

  useEffect(() => {
    setSettings(loadSettings(token));
    setAudit(listAudit(token));
  }, [token]);

  // Side effects stay out of the state updater: React runs updaters during
  // render (twice in StrictMode), so saving there broadcast `perpsx:settings`
  // mid-render and logged every change twice.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const flashTimer = useRef<number | undefined>(undefined);
  const persist = useCallback((updater: UserSettings | ((prev: UserSettings) => UserSettings)) => {
    const next = typeof updater === 'function' ? updater(settingsRef.current) : updater;
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next, token);
    logAudit('settings.update', 'Updated preferences', { wallet: token });
    setAudit(listAudit(token));
    setSavedFlash(true);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setSavedFlash(false), 1500);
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
    { id: 'trading', label: 'Trading', hint: 'Orders and risk defaults' },
    { id: 'alerts', label: 'Alerts', hint: 'Sounds and notifications' },
    { id: 'display', label: 'Display', hint: 'Layout and chart' },
    { id: 'shortcuts', label: 'Shortcuts', hint: 'Keyboard controls' },
    { id: 'privacy', label: 'Privacy', hint: 'Data and diagnostics' },
    ...(token && flags.multiAccount ? [{ id: 'wallet', label: 'Wallet', hint: 'Roles and accounts' }] : []),
  ];

  return (
    <div className="mx-auto max-w-[960px] px-4 pb-8 pt-6 sm:px-6 sm:pt-9">
      <PageHeader
        title="Settings"
        description="Trading defaults, alerts, display, privacy and wallet preferences."
        actions={<div className="flex items-center gap-2">
          <span
            aria-live="polite"
            className={clsx(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-micro font-medium transition-all duration-300',
              savedFlash ? 'border-green/30 bg-green/10 text-green opacity-100 translate-y-0' : 'border-transparent opacity-0 -translate-y-0.5',
            )}
          >
            <Check aria-hidden="true" size={11} />{savedFlash ? 'Saved' : ''}
          </span>
          <Button variant="secondary" size="sm" onClick={resetDefaults} className="gap-1.5">
            <RotateCcw aria-hidden="true" size={13} />Reset
          </Button>
        </div>}
      />

      {!token ? (
        <Card className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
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
          className="group mb-5 flex items-center gap-4 rounded-[var(--radius-panel)] border border-border bg-surface p-4 transition-colors hover:border-border-hover hover:bg-surface-2/60 focus-ring sm:p-5"
        >
          <span className="shrink-0 rounded-full ring-1 ring-white/10 ring-offset-2 ring-offset-surface"><AddressAvatar address={user.walletAddress} size={44} /></span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-medium">
              <span className="truncate">{user.displayName}</span>
              <span className="shrink-0 rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-xs font-medium capitalize text-text-muted">{walletRole}</span>
            </p>
            <p className="mt-1 font-mono text-xs text-text-dim">{user.walletAddress.slice(0, 10)}…{user.walletAddress.slice(-6)}</p>
            <p className="mt-1 text-xs text-text-dim">Edit your account profile</p>
          </div>
          <span className="hidden items-center gap-1.5 text-xs text-text-muted transition-colors group-hover:text-white sm:inline-flex">Profile <ChevronRight aria-hidden="true" size={14} className="transition-transform group-hover:translate-x-0.5" /></span>
          <ChevronRight aria-hidden="true" size={17} className="shrink-0 text-text-dim sm:hidden" />
        </Link>
      )}

      <Card padding={false} className="overflow-hidden">
        <div className="grid min-w-0 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="min-w-0 border-b border-border p-2 lg:border-b-0 lg:border-r lg:p-3">
          <p className="hidden px-3 pb-2 pt-1 text-[10px] font-medium uppercase tracking-[0.12em] text-text-dim lg:block">Preferences</p>
          <div role="tablist" aria-label="Settings sections" className="flex gap-1 overflow-x-auto [scrollbar-width:none] lg:flex-col">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`settings-tab-${t.id}`}
                aria-controls={tab === t.id ? `settings-panel-${t.id}` : undefined}
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={clsx(
                  'flex shrink-0 flex-1 items-center gap-2 rounded-[calc(var(--radius-panel)-8px)] px-3 py-2.5 text-left text-sm font-medium transition-all duration-200 focus-ring lg:w-full lg:flex-none',
                  tab === t.id
                    ? 'bg-white/[0.08] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]'
                    : 'text-text-muted hover:bg-white/[0.04] hover:text-white',
                )}
              >
                <span aria-hidden="true" className={clsx('hidden h-1.5 w-1.5 shrink-0 rounded-full lg:block', tab === t.id ? 'bg-brand' : 'bg-transparent')} />
                <span className="min-w-0">
                  <span className="block whitespace-nowrap">{t.label}</span>
                  <span className={clsx('mt-0.5 hidden text-[10px] font-normal lg:block', tab === t.id ? 'text-text-muted' : 'text-text-dim')}>{t.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </aside>

        <div id={`settings-panel-${tab}`} role="tabpanel" aria-labelledby={`settings-tab-${tab}`} className="min-w-0 px-5 py-6 sm:px-7 sm:py-7">
          {tab === 'trading' && (
            <>
              <SettingSection title="Defaults">
                <div className="mb-5">
                  <div className="flex items-center justify-between text-sm mb-3">
                    <span className="text-text-muted">Leverage</span>
                    <span className="rounded-[calc(var(--radius-control)-4px)] bg-white/[0.06] px-2 py-0.5 font-data font-medium tabular-nums">{settings.defaultLeverage}×</span>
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
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-micro text-text-dim">1×</span>
                    <div className="flex gap-1">
                      {[2, 5, 10, 20].map((x) => (
                        <button
                          key={x}
                          type="button"
                          onClick={() => patch({ defaultLeverage: x })}
                          aria-pressed={settings.defaultLeverage === x}
                          className={clsx(
                            'rounded-[calc(var(--radius-control)-4px)] border px-3 py-2 md:px-2.5 md:py-1 text-xs font-medium tabular-nums transition-colors focus-ring',
                            settings.defaultLeverage === x ? 'border-white/[0.18] bg-white/[0.08] text-white' : 'border-border text-text-muted hover:text-white hover:border-border-hover',
                          )}
                        >
                          {x}×
                        </button>
                      ))}
                    </div>
                    <span className="text-micro text-text-dim">20×</span>
                  </div>
                  <p className="mt-2 text-micro text-text-dim">Markets with a lower maximum use their own cap.</p>
                </div>
                <div>
                  <p className="text-sm text-text-muted mb-2.5">Margin mode</p>
                  <Tabs
                    fill
                    label="Default margin mode"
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
                <SettingToggle
                  label="Cancel orders if PerpsX disconnects"
                  desc="While on, PerpsX renews a 60-second cancel-all with Polymarket every 20 seconds. If the app closes, crashes or loses connection, all your open orders are cancelled about a minute later. Polymarket limits how many times this can fire per day."
                  checked={!!settings.trading.autoCancel}
                  onChange={(v) => patchTrading({ autoCancel: v })}
                />
                <AutoCancelStatusLine enabled={!!settings.trading.autoCancel} />
              </SettingSection>
              <BuilderFeeSettingsSection />
            </>
          )}

          {tab === 'alerts' && (
            <SettingSection title="Notifications">
              <SettingToggle
                label="Sounds"
                desc="A short sound for fills, triggered price alerts and liquidation warnings"
                checked={settings.notifications.sounds !== false}
                onChange={(v) => patchNotifications({ sounds: v })}
              />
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
              <div className="mt-6 border-t border-border pt-5">
                <h3 className="mb-3 text-sm font-semibold">Email alerts</h3>
                <EmailSettings />
              </div>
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
              <SettingSection title="Sync across devices">
                <CloudSyncSettings />
              </SettingSection>
              <SettingSection title="Trading sessions">
                <TradingSessionsSettings />
              </SettingSection>
              <SettingSection title="Your data on our server">
                <ServerDataSettings />
              </SettingSection>
              <SettingSection title="Optional diagnostics">
                <p className="text-xs leading-relaxed text-text-muted mb-3">Allow Sentry to receive scrubbed browser error reports to help diagnose failures. This is off until you opt in. {flags.analytics ? 'Page views are counted with cookieless, anonymous analytics.' : 'No product analytics are used.'}</p>
                <SettingToggle
                  label="Share diagnostic error reports"
                  desc="You can revoke this choice at any time."
                  checked={sentryConsent}
                  onChange={(accepted) => { setSentryConsent(accepted); setSentryConsentState(accepted); }}
                />
              </SettingSection>
              <SettingSection title="Stored on this device">
                <p className="text-xs leading-relaxed text-text-muted mb-3">PerpsX keeps preferences, account labels and roles, a capped audit log, app session state, Polymarket trading-session credentials, and temporary order identifiers in browser storage. Signing out keeps this browser’s trading key for reuse until it expires. Clear data attempts to revoke it first when the trading session is active; if you are already signed out, revoke it from Trading sessions before clearing browser storage.</p>
                <Button variant="secondary" size="sm" onClick={() => setConfirmClear(true)}>Clear PerpsX data</Button>
                <Dialog
                  open={confirmClear}
                  onClose={() => { if (!clearing) setConfirmClear(false); }}
                  title="Clear PerpsX data?"
                  size="sm"
                  footer={<DialogActions onCancel={() => setConfirmClear(false)} confirmLabel="Clear data" confirmVariant="danger" loading={clearing}
                    onConfirm={() => {
                      setClearing(true);
                      void (async () => {
                        try {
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
                        } finally {
                          setClearing(false);
                          setConfirmClear(false);
                        }
                      })();
                    }} />}
                >
                  <p className="text-sm leading-relaxed text-text-muted">This signs you out and removes your settings, chart drawings, price alerts, saved accounts and activity log from this browser, and revokes your trading session at Polymarket when it can. Your funds and positions on Polymarket are not affected. Data synced to your account stays on the server until you delete it above.</p>
                </Dialog>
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
                  <p className="text-sm font-semibold text-white mb-2">Recent wallets</p>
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
              <div className="max-h-64 overflow-y-auto rounded-[var(--radius-control)] border border-border divide-y divide-border">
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
