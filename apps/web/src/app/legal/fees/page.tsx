import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import { LAST_UPDATED } from '../constants';
import { LegalContents } from '../legal-contents';
import { readBuilderFee } from '@/lib/server/builder-fee';

// Re-read the PerpsX fee switch (including the instant pause) every five minutes.
export const revalidate = 300;

const pct = (rate: string) => `${(Number(rate) * 100).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}%`;
export const metadata: Metadata = pageMetadata({ title: 'Fees', description: 'Trading fees for perpetual futures on Polymarket Perps through PerpsX: maker and taker fees, volume tiers, funding, and deposit and withdrawal costs.', path: '/legal/fees' });
export default async function FeesPage() {
  const fee = (await readBuilderFee()).active;
  return <article className="max-w-[760px] text-sm text-text-muted leading-relaxed"><h1 className="text-3xl font-semibold text-white mb-2">Fees &amp; Refunds</h1><p className="text-xs mb-8">Last updated: {LAST_UPDATED}</p>
      <LegalContents items={[{ id: 'fees', label: 'Trading fees' }, { id: 'transactions', label: 'Network costs' }, { id: 'refunds', label: 'Refunds' }]} /><div className="space-y-7">
  <section id="fees"><h2 className="text-white text-base font-medium mb-2">Trading fees</h2><p>Polymarket charges fees for trading. Rates and eligibility can change; review the fee information shown by Polymarket before trading. {fee
    ? <> PerpsX charges a fee of {pct(fee.feeRate)} of each filled order&apos;s notional value, including orders that close or reduce a position. Polymarket collects it with its own fee and pays it to PerpsX. It applies only after you approve it with a signature in your wallet; until then your orders do not pay it. You can revoke the approval at any time in Settings, after which new orders stop paying it; orders already placed keep the terms they were placed with.{fee.required ? ' Opening or increasing a position on PerpsX requires the approval; closing positions and cancelling orders never do.' : ''}</>
    : ' PerpsX currently charges no additional trading fee.'}</p></section>
  <section id="transactions"><h2 className="text-white text-base font-medium mb-2">Network costs</h2><p>Blockchain transactions may incur network fees charged by the network or wallet provider. PerpsX does not collect or control those fees.</p></section>
  <section id="refunds"><h2 className="text-white text-base font-medium mb-2">Refunds</h2><p>On-chain transactions are generally irreversible and cannot be refunded by PerpsX. {fee ? 'Polymarket\'s trading fees, losses, and third-party charges are not collected by PerpsX and PerpsX cannot refund them. If you believe the PerpsX fee was charged on an order in error, contact PerpsX.' : 'Trading fees, losses, and third-party charges are not collected by PerpsX and PerpsX cannot refund them.'} For charges collected by another provider, contact that provider.</p></section>
</div></article>; }
