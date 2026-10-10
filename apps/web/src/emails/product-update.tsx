import { Section, Text } from '@react-email/components';
import { Divider, Eyebrow, Heading, Layout, Paragraph, PrimaryButton } from './components';
import { color } from './theme';

export interface ProductUpdateEmailProps {
  appUrl: string;
  unsubscribeUrl: string;
  footerAddress?: string;
  title: string;
  intro: string;
  items: { title: string; body: string }[];
  ctaLabel: string;
  ctaUrl: string;
}

/** Marketing: what is new in PerpsX. */
export default function ProductUpdateEmail(p: ProductUpdateEmailProps) {
  return (
    <Layout preview={p.intro} appUrl={p.appUrl} unsubscribeUrl={p.unsubscribeUrl} footerAddress={p.footerAddress}>
      <Eyebrow>What&apos;s new</Eyebrow>
      <Heading>{p.title}</Heading>
      <Paragraph muted>{p.intro}</Paragraph>
      <Section style={{ margin: '10px 0 26px' }}>
        {p.items.map((item) => (
          <Section key={item.title} style={{ borderLeft: `2px solid ${color.lime}`, padding: '2px 0 2px 16px', margin: '0 0 18px' }}>
            <Text style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 600, color: color.text }}>{item.title}</Text>
            <Text style={{ margin: 0, fontSize: 14, lineHeight: '21px', color: color.muted }}>{item.body}</Text>
          </Section>
        ))}
      </Section>
      <PrimaryButton href={p.ctaUrl}>{p.ctaLabel}</PrimaryButton>
      <Divider />
      <Paragraph muted>Reply to this email with feedback; the team reads every message.</Paragraph>
    </Layout>
  );
}

ProductUpdateEmail.PreviewProps = {
  appUrl: 'https://www.perpsxdex.xyz',
  unsubscribeUrl: 'https://www.perpsxdex.xyz/settings',
  title: 'Trade journal, risk sizing and a market screener',
  intro: 'Three tools that make the terminal faster to use and easier to learn from.',
  items: [
    { title: 'Size by risk', body: 'Enter what you are willing to lose and a stop price; the order ticket fills in the size and the stop loss.' },
    { title: 'Trade journal', body: 'Notes and tags on every closed trade, with win rate, profit factor and results by setup.' },
    { title: 'Market screener', body: 'Find the biggest movers, the highest and negative funding, and the deepest markets in one click.' },
  ],
  ctaLabel: 'Open the terminal',
  ctaUrl: 'https://www.perpsxdex.xyz/trade/6',
} satisfies ProductUpdateEmailProps;
