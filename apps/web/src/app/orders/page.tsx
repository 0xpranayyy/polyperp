'use client';

import Link from 'next/link';
import { ArrowUpRight, ListOrdered } from 'lucide-react';
import { AccountPageGate } from '@/components/account-page-gate';
import { AccountActivityTabs } from '@/components/account/account-activity-tabs';
import { OpenOrdersPanel } from '@/components/open-orders';
import { Button, Card, PageHeader } from '@/components/ui';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { useAccountData } from '@/hooks/use-account-data';

export default function OpenOrdersPage() {
  const account = useAccountData();

  return (
    <AccountPageGate state={account} connectTitle="Connect to see your open orders" connectDescription="Resting orders on your Polymarket Perps account.">
      <div className="mx-auto max-w-[1100px] animate-fade-in px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 md:pb-8 sm:pt-8">
        <PageHeader title="Open orders" description="Orders resting on Polymarket Perps until they fill or are cancelled."
          actions={<Button asChild size="sm"><Link href={DEFAULT_TRADE_HREF}>The Terminal<ArrowUpRight aria-hidden="true" size={14} /></Link></Button>} />
        <AccountActivityTabs active="open" />
        <Card padding={false}><OpenOrdersPanel /></Card>
        <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-text-dim"><ListOrdered aria-hidden="true" size={14} className="mt-0.5 shrink-0" />Order status is read from Polymarket. If a request is still pending, refresh before submitting a replacement.</p>
      </div>
    </AccountPageGate>
  );
}
