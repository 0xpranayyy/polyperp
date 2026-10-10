import { Eyebrow, Figure, Heading, Layout, Paragraph, PrimaryButton, Small, Stats } from './components';
import { price } from './theme';

export interface PriceAlertEmailProps {
  appUrl: string;
  /** Link that turns off these emails. */
  unsubscribeUrl?: string;
  marketId: string;
  symbol: string;
  direction: 'above' | 'below';
  targetPrice: number;
  markPrice: number;
  triggeredAt: string;
}

/** Transactional: a price alert the user set has triggered. */
export default function PriceAlertEmail(p: PriceAlertEmailProps) {
  return (
    <Layout preview={`${p.symbol} is ${p.direction} ${price(p.targetPrice)}.`} appUrl={p.appUrl} unsubscribeUrl={p.unsubscribeUrl}>
      <Eyebrow>Price alert</Eyebrow>
      <Heading>{p.symbol} is {p.direction === 'above' ? 'at or above' : 'at or below'} {price(p.targetPrice)}</Heading>
      <Paragraph muted>The alert you set has triggered. It will not fire again unless you set a new one.</Paragraph>
      <Figure label="Mark price" value={price(p.markPrice)} tone={p.direction === 'above' ? 'up' : 'down'} />
      <Stats rows={[
        { label: 'Alert', value: `${p.direction === 'above' ? 'Above' : 'Below'} ${price(p.targetPrice)}` },
        { label: 'Triggered', value: p.triggeredAt },
      ]} />
      <PrimaryButton href={`${p.appUrl}/trade/${p.marketId}`}>Open {p.symbol}</PrimaryButton>
      <Small>Alerts use the mark price, the same price that drives margin and liquidations.</Small>
    </Layout>
  );
}

PriceAlertEmail.PreviewProps = {
  appUrl: 'https://www.perpsxdex.xyz', marketId: '6', symbol: 'ETH-USD', direction: 'above', targetPrice: 3_500, markPrice: 3_512.4, triggeredAt: '10 Oct 2026, 14:32 UTC',
} satisfies PriceAlertEmailProps;
