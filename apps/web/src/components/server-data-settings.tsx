'use client';

import { useEffect, useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { useCloudSync } from '@/lib/cloud-sync';
import { useRewardsStore } from '@/lib/rewards-client';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';

/** Settings → Privacy: download or delete what the server stores for this wallet. */
export function ServerDataSettings() {
  const [state, setState] = useState<'unknown' | 'off' | 'signed-out' | 'ready'>('unknown');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/me/data', { method: 'HEAD', credentials: 'same-origin' }).then((r) => setState(r.status === 404 ? 'off' : r.status === 401 ? 'signed-out' : 'ready')).catch(() => setState('off'));
  }, []);

  if (state === 'unknown' || state === 'off') return null;
  if (state === 'signed-out') return <p className="text-xs text-text-dim">Sign in with your wallet (Sync, Rewards or Email alerts) to download or delete the data stored on our server.</p>;

  const download = async () => {
    setBusy('download');
    try {
      const res = await fetch('/api/me/data', { credentials: 'same-origin' });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      Object.assign(document.createElement('a'), { href: url, download: `perpsx-data-${new Date().toISOString().slice(0, 10)}.json` }).click();
      URL.revokeObjectURL(url);
    } catch { pushToast('Could not download your data. Try again.', 'error'); }
    finally { setBusy(null); }
  };

  const remove = async () => {
    setBusy('delete');
    try {
      const res = await fetch('/api/me/data', { method: 'DELETE', credentials: 'same-origin' });
      if (!res.ok) throw new Error();
      useRewardsStore.getState().reset();
      await useCloudSync.getState().init();
      pushToast('Your server data was deleted.', 'success');
      setConfirm(false);
    } catch { pushToast('Could not delete your data. Try again.', 'error'); }
    finally { setBusy(null); }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-text-muted">Download includes Rewards, PerpsX access and referral details, email settings, synced preferences, activity and campaign attribution. Deletion removes your identifiable account data and disables your referral code. Minimal pseudonymous redemption and security audit records may remain for integrity; backups expire within 120 days. Your Polymarket positions and funds are not affected.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" loading={busy === 'download'} onClick={() => void download()}><Download aria-hidden="true" size={14} />Download my data</Button>
        {!confirm
          ? <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}><Trash2 aria-hidden="true" size={14} />Delete my server data</Button>
          : <>
              <Button size="sm" variant="danger" loading={busy === 'delete'} onClick={() => void remove()}>Delete permanently</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
            </>}
      </div>
      {confirm && <p className="text-xs text-amber-300">This permanently removes PerpsX records linked to this wallet and PerpsX account identity, including Rewards history, access entitlement, email and synced data. Your referral code stops working. Minimal pseudonymous access-code redemption and security audit records may remain; deleted backup copies expire within 120 days. This cannot be undone and does not affect positions or funds held with Polymarket.</p>}
    </div>
  );
}
