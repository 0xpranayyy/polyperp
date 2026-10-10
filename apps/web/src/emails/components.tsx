import type { ReactNode } from 'react';
import { Body, Button, Column, Container, Head, Hr, Html, Link, Preview, Row, Section, Text } from '@react-email/components';
import { color, font } from './theme';

export interface LayoutProps {
  preview: string;
  appUrl: string;
  children: ReactNode;
  /** Marketing email: shows the unsubscribe link. Transactional email: shows notification settings. */
  unsubscribeUrl?: string;
  /** Postal address for marketing email, if your jurisdiction requires one. */
  footerAddress?: string;
}

/** Shared frame: wordmark, a single card, and a quiet footer. */
export function Layout({ preview, appUrl, children, unsubscribeUrl, footerAddress }: LayoutProps) {
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <meta name="color-scheme" content="dark" />
        <meta name="supported-color-schemes" content="dark" />
        <style>{`a { color: ${color.lime}; } @media (max-width: 600px) { .px-card { padding: 28px 22px !important; } .h1 { font-size: 26px !important; line-height: 32px !important; } }`}</style>
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ margin: 0, padding: '32px 12px', backgroundColor: color.page, fontFamily: font.sans, color: color.text }}>
        <Container style={{ width: '100%', maxWidth: 600 }}>
          <Section style={{ padding: '0 8px 20px' }}>
            <Row>
              <Column>
                <Link href={appUrl} style={{ textDecoration: 'none' }}>
                  <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: color.text }}>Perps</span>
                  <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: color.lime }}>X</span>
                </Link>
              </Column>
              <Column align="right">
                <Text style={{ margin: 0, fontSize: 12, color: color.dim }}>on Polymarket Perps</Text>
              </Column>
            </Row>
          </Section>

          <Section className="px-card" style={{ backgroundColor: color.card, border: `1px solid ${color.line}`, borderRadius: 18, padding: '36px 36px 32px' }}>
            {children}
          </Section>

          <Section style={{ padding: '24px 8px 0' }}>
            <Text style={{ margin: '0 0 10px', fontSize: 12, lineHeight: '18px', color: color.dim }}>
              Perpetual futures are leveraged and can lose more than you expect; positions can be liquidated. PerpsX is an interface to Polymarket Perps and never holds your keys or funds. Nothing in this email is investment advice.
            </Text>
            <Text style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: color.dim }}>
              {unsubscribeUrl
                ? <><Link href={unsubscribeUrl} style={{ color: color.muted, textDecoration: 'underline' }}>Unsubscribe</Link>{' · '}</>
                : <><Link href={`${appUrl}/settings`} style={{ color: color.muted, textDecoration: 'underline' }}>Notification settings</Link>{' · '}</>}
              <Link href={`${appUrl}/legal/privacy`} style={{ color: color.muted, textDecoration: 'underline' }}>Privacy</Link>
              {footerAddress ? ` · ${footerAddress}` : ''}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export function Eyebrow({ children, tone = 'lime' }: { children: ReactNode; tone?: 'lime' | 'warn' | 'down' | 'muted' }) {
  const c = { lime: color.lime, warn: color.warn, down: color.down, muted: color.muted }[tone];
  return <Text style={{ margin: '0 0 14px', fontSize: 12, fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase', color: c }}>{children}</Text>;
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text className="h1" style={{ margin: '0 0 14px', fontSize: 30, lineHeight: '36px', fontWeight: 700, letterSpacing: '-0.02em', color: color.text }}>{children}</Text>;
}

export function Paragraph({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return <Text style={{ margin: '0 0 16px', fontSize: 15, lineHeight: '24px', color: muted ? color.muted : color.text }}>{children}</Text>;
}

/** Big figure, e.g. the headline PnL or the distance to liquidation. */
export function Figure({ label, value, tone }: { label: string; value: string; tone?: 'up' | 'down' | 'warn' }) {
  const c = tone === 'up' ? color.up : tone === 'down' ? color.down : tone === 'warn' ? color.warn : color.text;
  return (
    <Section style={{ margin: '6px 0 22px' }}>
      <Text style={{ margin: 0, fontSize: 12, color: color.muted }}>{label}</Text>
      <Text style={{ margin: '4px 0 0', fontSize: 40, lineHeight: '46px', fontWeight: 700, letterSpacing: '-0.03em', fontFamily: font.sans, fontVariantNumeric: 'tabular-nums', color: c }}>{value}</Text>
    </Section>
  );
}

/** Label/value rows in a quiet inset panel. */
export function Stats({ rows }: { rows: { label: string; value: string; tone?: 'up' | 'down' | 'warn' }[] }) {
  return (
    <Section style={{ backgroundColor: color.raised, border: `1px solid ${color.line}`, borderRadius: 12, padding: '6px 18px', margin: '0 0 24px' }}>
      {rows.map((r, i) => (
        <Row key={r.label} style={{ borderTop: i ? `1px solid ${color.line}` : undefined }}>
          <Column style={{ padding: '11px 0' }}><Text style={{ margin: 0, fontSize: 13, color: color.muted }}>{r.label}</Text></Column>
          <Column align="right" style={{ padding: '11px 0' }}>
            <Text style={{ margin: 0, fontSize: 14, fontWeight: 600, fontFamily: font.sans, fontVariantNumeric: 'tabular-nums', color: r.tone === 'up' ? color.up : r.tone === 'down' ? color.down : r.tone === 'warn' ? color.warn : color.text }}>{r.value}</Text>
          </Column>
        </Row>
      ))}
    </Section>
  );
}

export function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button href={href} style={{ display: 'inline-block', backgroundColor: color.lime, color: color.ink, fontSize: 15, fontWeight: 700, textDecoration: 'none', borderRadius: 12, padding: '14px 26px' }}>
      {children}
    </Button>
  );
}

export function Divider() {
  return <Hr style={{ border: 'none', borderTop: `1px solid ${color.line}`, margin: '26px 0' }} />;
}

export function Small({ children }: { children: ReactNode }) {
  return <Text style={{ margin: '18px 0 0', fontSize: 12, lineHeight: '18px', color: color.dim }}>{children}</Text>;
}
