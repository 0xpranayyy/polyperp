'use client';

import { useState } from 'react';
import { useFundWallet } from '@privy-io/react-auth';
import { polygon } from 'viem/chains';
import { CreditCard } from 'lucide-react';
import clsx from 'clsx';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { pushToast } from '@/lib/toast-store';
import { Button, Input } from '@/components/ui';

const PRESETS = ['50', '100', '250'];

/**
 * Buy USDC with a card through Privy's on-ramp (MoonPay or Coinbase, as
 * enabled in the Privy dashboard). The USDC lands on Polygon in the connected
 * wallet; the user then deposits it with "Your wallet". The provider handles
 * payment and identity checks; PerpsX never sees card details.
 */
export function CardOnramp({ onDone }: { onDone: () => void }) {
  const { address } = usePolymarketWalletClient();
  const [amount, setAmount] = useState('100');
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const { fundWallet } = useFundWallet({ onUserExited: () => setBusy(false) });

  const start = async () => {
    if (!address) return;
    setBusy(true);
    try {
      await fundWallet({ address, options: { chain: polygon, asset: 'USDC', amount } });
      setStarted(true);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'The card purchase could not start', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-text-muted">
        Buy USDC on Polygon with a card or bank transfer through our payment partner. It arrives in your connected wallet, usually within minutes; then deposit it with <span className="text-white">Your wallet</span>. The partner may ask you to verify your identity and charges its own fee.
      </p>
      <Input label="Amount" type="number" inputMode="decimal" min={20} suffix="USD" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <div className="flex gap-1.5">
        {PRESETS.map((p) => (
          <button key={p} type="button" onClick={() => setAmount(p)} aria-pressed={amount === p}
            className={clsx('flex-1 rounded-lg border py-1.5 text-xs transition-colors focus-ring', amount === p ? 'border-white/40 text-white' : 'border-border text-text-dim hover:text-white')}>
            ${p}
          </button>
        ))}
      </div>
      <Button className="w-full" loading={busy} disabled={!address || !(Number(amount) > 0)} onClick={() => void start()}>
        <CreditCard aria-hidden="true" size={15} />Buy USDC with card
      </Button>
      {started && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-xs text-green">
          Purchase started. When the USDC arrives, deposit it from your wallet.
          <Button size="sm" variant="secondary" onClick={onDone}>Deposit from your wallet</Button>
        </div>
      )}
      {!address && <p className="text-xs text-text-dim">Connect a wallet first.</p>}
    </div>
  );
}
