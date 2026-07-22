'use client';

import { WalletConnectButton } from '@/components/wallet-connect-button';

export function ConnectPrompt({
  title = 'Connect wallet',
  description,
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 sm:py-20 px-4 text-center max-w-sm mx-auto">
      <h2 className="text-lg font-semibold tracking-tight mb-4">{title}</h2>
      {description && (
        <p className="text-sm text-text-muted mb-6 leading-relaxed">{description}</p>
      )}
      <WalletConnectButton />
    </div>
  );
}
