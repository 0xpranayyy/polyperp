import Link from 'next/link';

export default function PrivacyPage() {
  return (
    <div className="max-w-[720px] mx-auto px-4 py-12">
      <p className="text-[10px] uppercase tracking-[0.2em] text-text-dim mb-3">Legal</p>
      <h1 className="text-3xl font-semibold mb-2">Privacy Policy</h1>
      <p className="text-sm text-text-muted mb-8">Last updated: July 22, 2026</p>

      <div className="space-y-6 text-sm text-text-muted leading-relaxed">
        <section>
          <h2 className="text-white text-base font-medium mb-2">What we store locally</h2>
          <p>
            PerpsX stores trading preferences, session credentials, and UI settings in your browser (localStorage).
            This data stays on your device unless you clear site data.
          </p>
        </section>
        <section>
          <h2 className="text-white text-base font-medium mb-2">Wallet &amp; on-chain activity</h2>
          <p>
            When you connect a wallet, your public address is used to open a Polymarket Perps session.
            Transactions and balances are public on Polygon. We do not receive your private keys.
          </p>
        </section>
        <section>
          <h2 className="text-white text-base font-medium mb-2">Third parties</h2>
          <p>
            Authentication may use Privy. Market data and trading APIs are provided by Polymarket.
            Optional error reporting (Sentry) only runs if a DSN is configured by the operator.
            Those services have their own privacy policies.
          </p>
        </section>
        <section>
          <h2 className="text-white text-base font-medium mb-2">No sale of personal data</h2>
          <p>
            PerpsX does not sell personal information. We do not operate an account database of emails/passwords for mainnet wallet users.
          </p>
        </section>
      </div>

      <p className="mt-10 text-sm">
        <Link href="/legal/terms" className="text-white underline underline-offset-4">Terms of Use</Link>
        {' · '}
        <Link href="/" className="text-text-muted hover:text-white">Home</Link>
      </p>
    </div>
  );
}
