'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { createContext, useContext, useState, type ReactNode, type AriaAttributes } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { useStore } from '@/lib/store';

const FundingPanel = dynamic(() => import('./funding-panel'), {
  loading: () => <p role="status" className="py-16 text-center text-sm text-text-muted">Loading wallet…</p>,
});

const WalletNavigation = createContext<(() => void) | null>(null);

// Use a real button on the terminal, so even a tap during hydration cannot
// navigate away from an order draft. Preserve ordinary links elsewhere.
export function FundingNavItem({ href, onClick, ...props }: {
  href: string;
  onClick?: () => void;
  children: ReactNode;
  title?: string;
  className: string;
  'aria-current'?: AriaAttributes['aria-current'];
}) {
  const show = useContext(WalletNavigation);
  if (href !== '/wallet' || !show) return <Link href={href} onClick={onClick} {...props} />;
  return <button type="button" aria-haspopup="dialog" onClick={() => { onClick?.(); show(); }} {...props} />;
}

export function TerminalFunding({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const token = useStore((s) => s.token);
  return (
    <WalletNavigation.Provider value={enabled ? () => setOpen(true) : null}>
      {children}
      {enabled && open && (
        <Dialog open title="Fund your account" onClose={() => setOpen(false)} size="md">
          <FundingPanel key={token} compact />
        </Dialog>
      )}
    </WalletNavigation.Provider>
  );
}
