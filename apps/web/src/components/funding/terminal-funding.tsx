'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { createContext, useContext, useEffect, useState, type ReactNode, type AriaAttributes } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { useStore } from '@/lib/store';

const FundingPanel = dynamic(() => import('./funding-panel'), {
  loading: () => <p role="status" className="py-16 text-center text-sm text-text-muted">Loading wallet…</p>,
});

const WalletNavigation = createContext<{open: () => void; terminal: boolean} | null>(null);

// Use a real button on the terminal, so even a tap during hydration cannot
// navigate away from an order draft. Preserve ordinary links elsewhere.
export function FundingNavItem({ href, onClick, deposit, ...props }: {
  href: string;
  deposit?: boolean;
  onClick?: () => void;
  children: ReactNode;
  title?: string;
  className: string;
  'aria-current'?: AriaAttributes['aria-current'];
}) {
  const show = useContext(WalletNavigation);
  if (href !== '/wallet' || !show || (!show.terminal && !deposit)) return <Link href={href} onClick={onClick} {...props} />;
  return <button type="button" aria-haspopup="dialog" onClick={() => { onClick?.(); show.open(); }} {...props} />;
}

export function TerminalFunding({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const show = () => setOpen(true);
    window.addEventListener('perpsx:fund', show);
    return () => window.removeEventListener('perpsx:fund', show);
  }, [enabled]);
  const token = useStore((s) => s.token);
  return (
    <WalletNavigation.Provider value={{terminal: enabled, open: () => setOpen(true)}}>
      {children}
      {open && (
        <Dialog open title="Fund your account" onClose={() => setOpen(false)} size="md">
          <FundingPanel key={token} compact />
        </Dialog>
      )}
    </WalletNavigation.Provider>
  );
}
