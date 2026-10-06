import type { Metadata } from 'next';
import { LAST_UPDATED } from '../constants';
import { LegalContents } from '../legal-contents';

export const metadata: Metadata = { title: 'Privacy Policy' };

const rows = [
  ['perpsx:storage-notice-dismissed', 'Whether you dismissed the local-storage notice.'],
  ['perpsx:sentry-consent', 'Your optional error-reporting consent choice.'],
  ['perpsx:settings', 'Wallet address and trading, notification, and display preferences.'],
  ['perpsx:audit-log', 'Up to 200 wallet-linked events: session open/renew/close, order place/cancel, position close, deposit, withdrawal, and settings updates.'],
  ['perpsx:accounts', 'Up to 20 account profiles containing address, label, role, and last-used time.'],
  ['polyperp:perps-credentials', 'Polymarket API session credentials, stored in browser localStorage as plaintext. Anyone with access to this browser profile may be able to read them.'],
  ['polyperp', 'The app persists the current token and user object through its client state store.'],
  ['sessionStorage', 'A per-order idempotency key used to avoid duplicate order submissions.'],
];

export default function PrivacyPage() {
  return (
    <article className="max-w-[760px] text-sm text-text-muted leading-relaxed">
      <p className="text-micro uppercase tracking-eyebrow text-text-dim mb-3">Legal</p>
      <h1 className="text-3xl font-semibold text-white mb-2">Privacy Policy</h1>
      <p className="text-xs mb-8">Last updated: {LAST_UPDATED}</p>
      <LegalContents items={[{ id: 'local-data', label: 'Data stored in your browser' }, { id: 'third-parties', label: 'Third-party services' }, { id: 'network-data', label: 'Wallet and network data' }, { id: 'retention', label: 'Retention and deletion' }, { id: 'rights', label: 'Your choices' }, { id: 'changes', label: 'Changes and contact' }]} />
      <div className="space-y-7">
        <section id="local-data"><h2 className="text-white text-base font-medium mb-2">Data stored in your browser</h2><p>PerpsX stores the following data locally to operate the trading interface. This data is not uploaded to a PerpsX account database by these storage mechanisms. Browser storage is not encrypted by PerpsX.</p>
          <div className="overflow-x-auto mt-4"><table className="w-full text-left text-xs"><thead><tr className="border-b border-border text-white"><th className="py-2 pr-4">Storage key</th><th className="py-2">Contents</th></tr></thead><tbody>{rows.map(([key, value]) => <tr key={key} className="border-b border-border/60 align-top"><th className="py-2 pr-4 font-mono font-normal text-text-muted">{key}</th><td className="py-2">{value}</td></tr>)}</tbody></table></div>
        </section>
        <section id="third-parties"><h2 className="text-white text-base font-medium mb-2">Third-party services</h2><p>Privy provides identity and embedded-wallet services. Polymarket provides market data, trading APIs, and WebSocket feeds. Sentry may receive diagnostic error reports only when the operator configures it and you enable optional error reporting. These providers process information under their own terms.</p></section>
        <section id="network-data"><h2 className="text-white text-base font-medium mb-2">Wallet and network data</h2><p>Your public wallet address and blockchain transactions are visible on the public Polygon network. PerpsX does not receive your wallet private key. Polymarket and your wallet provider handle their respective service data.</p></section>
        <section id="retention"><h2 className="text-white text-base font-medium mb-2">Retention and deletion</h2><p>Browser data remains until it expires, is replaced, or you clear it in Settings or your browser. The audit log is capped at 200 entries. Clearing browser data may end your trading session and remove preferences or local records.</p></section>
        <section id="rights"><h2 className="text-white text-base font-medium mb-2">Your choices</h2><p>You can review or clear locally stored PerpsX data and change optional error-reporting consent in Settings. You can also clear site data in your browser. On-chain records cannot be edited or deleted by PerpsX.</p></section>
        <section id="changes"><h2 className="text-white text-base font-medium mb-2">Changes and contact</h2><p>We may update this policy when the product or its data handling changes. The date above identifies the latest revision. Privacy contact: TODO(maintainer) — publish a monitored contact address.</p></section>
      </div>
    </article>
  );
}
