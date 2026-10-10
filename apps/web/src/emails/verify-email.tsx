import { Eyebrow, Heading, Layout, Paragraph, PrimaryButton, Small } from './components';

export interface VerifyEmailProps { appUrl: string; verifyUrl: string; walletShort: string }

/** Sent when someone adds or changes their email in Settings. */
export default function VerifyEmail({ appUrl, verifyUrl, walletShort }: VerifyEmailProps) {
  return (
    <Layout preview="Confirm your email to get PerpsX alerts." appUrl={appUrl}>
      <Eyebrow>Confirm your email</Eyebrow>
      <Heading>One click to turn on email alerts</Heading>
      <Paragraph muted>
        Confirm this address to receive alerts for wallet {walletShort}: price alerts you set and warnings when a position nears liquidation.
      </Paragraph>
      <PrimaryButton href={verifyUrl}>Confirm email</PrimaryButton>
      <Small>This link works for 24 hours. If you did not ask for this, ignore this email; nothing is sent until the address is confirmed.</Small>
    </Layout>
  );
}

VerifyEmail.PreviewProps = { appUrl: 'https://www.perpsxdex.xyz', verifyUrl: 'https://www.perpsxdex.xyz/api/email/verify?token=sample', walletShort: '0x8f3a…92c1' } satisfies VerifyEmailProps;
