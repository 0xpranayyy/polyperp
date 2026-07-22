import Link from 'next/link';

export default function TermsPage() {
  return (
    <div className="max-w-[720px] mx-auto px-4 py-12 prose-invert">
      <p className="text-[10px] uppercase tracking-[0.2em] text-text-dim mb-3">Legal</p>
      <h1 className="text-3xl font-semibold mb-2">Terms of Use</h1>
      <p className="text-sm text-text-muted mb-8">Last updated: July 22, 2026</p>

      <div className="space-y-6 text-sm text-text-muted leading-relaxed">
        <section>
          <h2 className="text-white text-base font-medium mb-2">1. Nature of the service</h2>
          <p>
            PerpsX is a frontend interface for trading perpetual futures via Polymarket Perps on Polygon mainnet.
            PerpsX does not custody your funds, operate the matching engine, or act as a broker-dealer.
            Orders, deposits, and withdrawals are executed through Polymarket&apos;s systems and your connected wallet.
          </p>
        </section>
        <section>
          <h2 className="text-white text-base font-medium mb-2">2. Risk disclosure</h2>
          <p>
            Leveraged perpetual futures are highly speculative. You can lose some or all of your deposited collateral.
            Positions may be liquidated. Funding rates and market volatility can amplify losses. Past performance is not indicative of future results.
          </p>
        </section>
        <section>
          <h2 className="text-white text-base font-medium mb-2">3. Eligibility &amp; jurisdiction</h2>
          <p>
            You are solely responsible for complying with laws that apply to you.
            PerpsX does not provide legal or tax advice and does not perform identity verification (KYC) on your behalf.
            Access may be restricted in certain jurisdictions by you, Polymarket, or network providers.
          </p>
        </section>
        <section>
          <h2 className="text-white text-base font-medium mb-2">4. No warranties</h2>
          <p>
            The interface is provided &quot;as is&quot; without warranties of uptime, accuracy, or fitness for a particular purpose.
            Market data may be delayed or incomplete. You trade at your own risk.
          </p>
        </section>
        <section>
          <h2 className="text-white text-base font-medium mb-2">5. Limitation of liability</h2>
          <p>
            To the maximum extent permitted by law, PerpsX and its contributors are not liable for trading losses,
            smart-contract or protocol failures, wallet compromise, or third-party (including Polymarket) outages.
          </p>
        </section>
      </div>

      <p className="mt-10 text-sm">
        <Link href="/legal/privacy" className="text-white underline underline-offset-4">Privacy Policy</Link>
        {' · '}
        <Link href="/" className="text-text-muted hover:text-white">Home</Link>
      </p>
    </div>
  );
}
