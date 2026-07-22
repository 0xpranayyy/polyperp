'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Copy, Check } from 'lucide-react';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, Input, Badge } from '@/components/ui/card';

export default function ProfilePage() {
  const router = useRouter();
  const { token, user, refreshUser } = useStore();
  const [stats, setStats] = useState<Awaited<ReturnType<typeof api.getPortfolioStats>> | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (!token) { router.push('/auth/login'); return; }
    api.getPortfolioStats(token).then(setStats);
    if (user) { setDisplayName(user.displayName); setBio(user.bio ?? ''); }
  }, [token, user, router]);

  const save = async () => {
    if (!token) return;
    setSaving(true);
    await api.updateProfile(token, { displayName, bio });
    await refreshUser();
    setSaving(false);
  };

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(''), 2000);
  };

  if (!user) return null;

  const initials = user.displayName.slice(0, 2).toUpperCase();

  return (
    <div className="max-w-[800px] mx-auto px-4 py-8 animate-fade-in">
      <h1 className="text-2xl font-semibold mb-8">Profile</h1>

      <div className="flex items-center gap-5 mb-8">
        <div className="w-20 h-20 rounded-2xl bg-surface-2 border border-border flex items-center justify-center text-2xl font-bold">{initials}</div>
        <div>
          <h2 className="text-xl font-semibold">{user.displayName}</h2>
          <p className="text-text-muted text-sm">{user.email}</p>
          <div className="flex gap-2 mt-2">
            <Badge variant="default">No PerpsX KYC</Badge>
            <Badge>{user.region === 'unspecified' ? 'Jurisdiction: you' : user.region}</Badge>
          </div>
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
          {[
            { label: 'Balance', value: `$${stats.balance.toFixed(2)}` },
            { label: 'Unrealized PnL', value: `${stats.unrealizedPnl >= 0 ? '+' : ''}$${stats.unrealizedPnl.toFixed(2)}`, positive: stats.unrealizedPnl >= 0 },
            { label: 'Total Trades', value: String(stats.totalTrades) },
            { label: 'Open Positions', value: String(stats.openPositions) },
          ].map((s) => (
            <Card key={s.label}>
              <p className="text-xs text-text-dim mb-1">{s.label}</p>
              <p className={clsx('text-lg font-semibold tabular-nums', s.positive === true && 'text-green', s.positive === false && 'text-red')}>{s.value}</p>
            </Card>
          ))}
        </div>
      )}

      <Card className="mb-6 space-y-4">
        <h3 className="font-medium">Edit profile</h3>
        <Input label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        <Input label="Bio" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Tell us about your trading style" />
        <Button onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</Button>
      </Card>

      <Card padding={false}>
        <div className="px-4 py-3 border-b border-border"><h3 className="font-medium text-sm">Wallet addresses</h3></div>
        {[
          { label: 'Wallet', value: user.walletAddress },
          { label: 'Proxy Wallet', value: user.proxyWalletAddress },
        ].map(({ label, value }) => (
          <div key={label} className="flex items-center justify-between px-4 py-3 border-b border-border last:border-0">
            <div>
              <p className="text-xs text-text-dim">{label}</p>
              <p className="text-sm font-mono truncate max-w-[280px]">{value}</p>
            </div>
            <button onClick={() => copy(value, label)} className="p-2 rounded-full hover:bg-surface-2 text-text-muted">
              {copied === label ? <Check size={14} className="text-green" /> : <Copy size={14} />}
            </button>
          </div>
        ))}
      </Card>
    </div>
  );
}
