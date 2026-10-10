import { Eyebrow, Figure, Heading, Layout, Paragraph, PrimaryButton, Small, Stats } from './components';
import { pct, price, usd } from './theme';

export interface LiquidationWarningEmailProps {
  appUrl: string;
  /** Link that turns off these emails. */
  unsubscribeUrl?: string;
  marketId: string;
  symbol: string;
  side: 'long' | 'short';
  size: number;
  leverage: number;
  markPrice: number;
  liquidationPrice: number;
  margin: number;
}

/** Transactional: a position is close to its liquidation price. */
export default function LiquidationWarningEmail(p: LiquidationWarningEmailProps) {
  const distance = ((p.liquidationPrice - p.markPrice) / p.markPrice) * 100;
  const sideLabel = p.side === 'long' ? 'Long' : 'Short';
  return (
    <Layout preview={`${p.symbol} ${sideLabel.toLowerCase()} is ${Math.abs(distance).toFixed(1)}% from liquidation.`} appUrl={p.appUrl} unsubscribeUrl={p.unsubscribeUrl}>
      <Eyebrow tone="warn">Liquidation warning</Eyebrow>
      <Heading>{p.symbol} {sideLabel.toLowerCase()} is close to liquidation</Heading>
      <Paragraph muted>
        A {Math.abs(distance).toFixed(1)}% move {p.side === 'long' ? 'down' : 'up'} from the current mark price reaches your liquidation price. Add margin, reduce the position, or set a stop to stay in control.
      </Paragraph>
      <Figure label="Distance to liquidation" value={pct(distance, 1)} tone="warn" />
      <Stats rows={[
        { label: 'Position', value: `${sideLabel} ${p.size} · ${p.leverage}×` },
        { label: 'Mark price', value: price(p.markPrice) },
        { label: 'Liquidation price', value: price(p.liquidationPrice), tone: 'down' },
        { label: 'Margin', value: usd(p.margin) },
      ]} />
      <PrimaryButton href={`${p.appUrl}/trade/${p.marketId}`}>Manage position</PrimaryButton>
      <Small>Prices move quickly. This email reflects the moment it was sent; check the terminal for live figures.</Small>
    </Layout>
  );
}

LiquidationWarningEmail.PreviewProps = {
  appUrl: 'https://www.perpsxdex.xyz', marketId: '6', symbol: 'BTC-USD', side: 'long', size: 0.25, leverage: 10,
  markPrice: 78_420, liquidationPrice: 74_850, margin: 2_051.25,
} satisfies LiquidationWarningEmailProps;
