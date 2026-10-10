import { Column, Link, Row, Section, Text } from '@react-email/components';
import { Divider, Eyebrow, Heading, Layout, Paragraph, PrimaryButton, Small } from './components';
import { color } from './theme';

export interface WelcomeEmailProps { appUrl: string; walletShort: string }

const STEPS = [
  { n: '1', title: 'Fund your account', body: 'Deposit USDC from Polygon or another chain. It becomes pUSD, your trading collateral.' },
  { n: '2', title: 'Pick a market', body: 'Crypto, stocks, indices and commodities, all margined from the same balance.' },
  { n: '3', title: 'Size by risk', body: 'Set what you are willing to lose and a stop; the ticket works out the size.' },
];

export default function WelcomeEmail({ appUrl, walletShort }: WelcomeEmailProps) {
  return (
    <Layout preview="Your PerpsX account is ready. Here is how to place your first trade." appUrl={appUrl}>
      <Eyebrow>Welcome</Eyebrow>
      <Heading>Your account is ready</Heading>
      <Paragraph muted>
        You are signed in with {walletShort}. Your positions and collateral live in your own Polymarket account; PerpsX is the terminal you trade from.
      </Paragraph>
      <Section style={{ margin: '8px 0 26px' }}>
        {STEPS.map((s) => (
          <Row key={s.n} style={{ marginBottom: 14 }}>
            <Column style={{ width: 40, verticalAlign: 'top' }}>
              <Text style={{ margin: 0, width: 28, height: 28, lineHeight: '28px', textAlign: 'center', borderRadius: 14, border: `1px solid ${color.line}`, fontSize: 12, fontWeight: 600, color: color.lime }}>{s.n}</Text>
            </Column>
            <Column style={{ verticalAlign: 'top' }}>
              <Text style={{ margin: '3px 0 2px', fontSize: 15, fontWeight: 600, color: color.text }}>{s.title}</Text>
              <Text style={{ margin: 0, fontSize: 14, lineHeight: '21px', color: color.muted }}>{s.body}</Text>
            </Column>
          </Row>
        ))}
      </Section>
      <PrimaryButton href={`${appUrl}/wallet`}>Fund your account</PrimaryButton>
      <Divider />
      <Paragraph muted>New to perpetual futures? The guides explain margin, funding and liquidation in plain words.</Paragraph>
      <Small>
        Read the docs at <Link href={`${appUrl}/docs`} style={{ color: color.lime, textDecoration: 'none' }}>{appUrl.replace(/^https?:\/\/(www\.)?/, '')}/docs</Link>
      </Small>
    </Layout>
  );
}

WelcomeEmail.PreviewProps = { appUrl: 'https://www.perpsxdex.xyz', walletShort: '0x8f3a…92c1' } satisfies WelcomeEmailProps;
