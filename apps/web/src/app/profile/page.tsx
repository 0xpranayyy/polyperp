'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { Copy, Check, Settings } from 'lucide-react';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { ConnectPrompt } from '@/components/connect-prompt';
import { Button } from '@/components/ui/button';
import { Card, Input } from '@/components/ui/card';

export default function ProfilePage() {
  const { token, user, refreshUser } = useStore();
  const [stats, setStats] = useState<Awaited<ReturnType<typeof api.getPortfolioStats>> | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState('');
  const [loadingStats, setLoadingStats] = useState(false);

  useEffect(() => {
    if (!token) return;
    setLoadingStats(true);
    api.getPortfolioStats(token)
      .then(setStats)
      .finally(() => setLoadingStats(false));
  }, [token]);

  useEffect(() => {
    if (user) setDisplayName(user.displayName);
  }, [user]);

  const save = async () => {
    if (!token) return;
    setSaving(true);
    await api.updateProfile(token, { displayName });
    await refreshUser();
    setSaving(false);
  };

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(''), 2000);
  };

  if (!token) {
    return (
      <div className="max-w-[800px] mx-auto px-4 py-8">
        <ConnectPrompt />
        <p className="text-center mt-2">
          <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-white">
            <Settings aria-hidden="true" size={14} />
            Settings
          </Link>
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-[800px] mx-auto px-4 py-16 flex flex-col items-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-border border-t-white animate-spin" />
      </div>
    );
  }

  const initials = user.displayName.slice(0, 2).toUpperCase();

  return (
    <div className="max-w-[800px] mx-auto px-4 py-8 animate-fade-in pb-24 md:pb-8">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-semibold">Profile</h1>
        <Link href="/settings" className="text-sm text-text-muted hover:text-white inline-flex items-center gap-1.5">
 aria-hidden="true"          <Settings size={14} />
          Settings
        </Link>
      </div>

      <div className="flex items-center gap-5 mb-8">
        <div className="w-16 h-16 rounded-2xl bg-surface-2 border border-border flex items-center justify-center text-xl font-bold shrink-0">
          {initials}
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold truncate">{user.displayName}</h2>
          <p className="text-xs text-text-dim font-mono truncate">{user.walletAddress}</p>
        </div>
      </div>

      {!loadingStats && stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
          {[
            { label: 'Balance', value: `$${stats.balance.toFixed(2)}` },
            { label: 'Unrealized', value: `${stats.unrealizedPnl >= 0 ? '+' : ''}$${stats.unrealizedPnl.toFixed(2)}`, positive: stats.unrealizedPnl >= 0 },
            { label: 'Trades', value: String(stats.totalTrades) },
            { label: 'Positions', value: String(stats.openPositions) },
          ].map((s) => (
            <Card key={s.label}>
              <p className="text-xs text-text-dim mb-1">{s.label}</p>
              <p className={clsx('text-lg font-semibold tabular-nums', s.positive === true && 'text-green', s.positive === false && 'text-red')}>{s.value}</p>
            </Card>
          ))}
        </div>
      )}

      <Card className="mb-6 space-y-4">
        <Input label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        <Button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
      </Card>

      <Card padding={false}>
        {[
          { label: 'Wallet', value: user.walletAddress },
          { label: 'Proxy', value: user.proxyWalletAddress },
        ].map(({ label, value }) => (
          <div key={label} className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border last:border-0">
            <div className="min-w-0">
              <p className="text-xs text-text-dim">{label}</p>
              <p className="text-sm font-mono truncate">{value}</p>
            </div>
            <button type="button" onClick={() => copy(value, label)} className="p-2 rounded-full hover:bg-surface-2 text-text-muted shrink-0" aria-label={`Copy ${label}`}>
              {copied === label ? <Check aria-hidden="true" size={14} className="text-green" /> : <Copy aria-hidden="true" size={14} />}
            </button>
          </div>
        ))}
      </Card>
    </div>
  );
}
