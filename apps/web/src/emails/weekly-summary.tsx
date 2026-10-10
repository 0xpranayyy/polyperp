import { Column, Row, Section, Text } from '@react-email/components';
import { Divider, Eyebrow, Figure, Heading, Layout, Paragraph, PrimaryButton, Stats } from './components';
import { color, font, pct, signedUsd, usd } from './theme';

export interface WeeklySummaryEmailProps {
  appUrl: string;
  unsubscribeUrl: string;
  weekLabel: string;
  netPnl: number;
  volume: number;
  trades: number;
  winRate: number | null;
  fundingNet: number;
  bestMarket: { symbol: string; pnl: number } | null;
  movers: { symbol: string; change: number }[];
}

/** Weekly recap of the trader's own activity plus the week's biggest movers. */
export default function WeeklySummaryEmail(p: WeeklySummaryEmailProps) {
  return (
    <Layout preview={`Your week on PerpsX: ${signedUsd(p.netPnl)} across ${p.trades} trades.`} appUrl={p.appUrl} unsubscribeUrl={p.unsubscribeUrl}>
      <Eyebrow tone="muted">{p.weekLabel}</Eyebrow>
      <Heading>Your week in review</Heading>
      <Figure label="Net realized PnL, after fees" value={signedUsd(p.netPnl)} tone={p.netPnl > 0 ? 'up' : p.netPnl < 0 ? 'down' : undefined} />
      <Stats rows={[
        { label: 'Volume', value: usd(p.volume, 0) },
        { label: 'Closed trades', value: String(p.trades) },
        { label: 'Win rate', value: p.winRate == null ? '—' : `${Math.round(p.winRate * 100)}%` },
        { label: 'Net funding', value: signedUsd(p.fundingNet), tone: p.fundingNet > 0 ? 'up' : p.fundingNet < 0 ? 'down' : undefined },
        ...(p.bestMarket ? [{ label: 'Best market', value: `${p.bestMarket.symbol} ${signedUsd(p.bestMarket.pnl)}`, tone: 'up' as const }] : []),
      ]} />
      {p.movers.length > 0 && (
        <>
          <Paragraph muted>Biggest moves this week</Paragraph>
          <Section style={{ margin: '0 0 26px' }}>
            <Row>
              {p.movers.slice(0, 3).map((m) => (
                <Column key={m.symbol} style={{ width: '33%', padding: '0 4px' }}>
                  <Section style={{ backgroundColor: color.raised, border: `1px solid ${color.line}`, borderRadius: 12, padding: '12px 14px' }}>
                    <Text style={{ margin: 0, fontSize: 13, fontWeight: 600, color: color.text }}>{m.symbol.replace(/-USD$/, '')}</Text>
                    <Text style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 600, fontFamily: font.sans, fontVariantNumeric: 'tabular-nums', color: m.change >= 0 ? color.up : color.down }}>{pct(m.change, 1)}</Text>
                  </Section>
                </Column>
              ))}
            </Row>
          </Section>
        </>
      )}
      <PrimaryButton href={`${p.appUrl}/history`}>Open your journal</PrimaryButton>
      <Divider />
      <Paragraph muted>Figures come from Polymarket Perps for your account. Past results do not predict future ones.</Paragraph>
    </Layout>
  );
}

WeeklySummaryEmail.PreviewProps = {
  appUrl: 'https://www.perpsxdex.xyz', unsubscribeUrl: 'https://www.perpsxdex.xyz/settings', weekLabel: 'Week of 5–11 October 2026',
  netPnl: 1_284.55, volume: 214_900, trades: 37, winRate: 0.62, fundingNet: -18.4,
  bestMarket: { symbol: 'ETH-USD', pnl: 912.1 },
  movers: [{ symbol: 'WLD-USD', change: 18.4 }, { symbol: 'NVDA-USD', change: 6.2 }, { symbol: 'GOLD-USD', change: -3.1 }],
} satisfies WeeklySummaryEmailProps;
