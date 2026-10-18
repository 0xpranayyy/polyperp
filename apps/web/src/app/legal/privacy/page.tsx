import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import { LegalContents } from '../legal-contents';

/** This page changed after the shared legal date. */
const PRIVACY_UPDATED = 'October 18, 2026';

export const metadata: Metadata = pageMetadata({ title: 'Privacy Policy', description: 'What PerpsX stores, where, and for how long; how wallet sign-in, email alerts, Rewards and sync handle your data; and how to download or delete it.', path: '/legal/privacy' });

const rows = [
  ['perpsx:storage-notice-dismissed', 'Whether you dismissed the local-storage notice.'],
  ['px_journal', 'Trade-journal notes and tags stored on this device.'],
  ['perpsx:sentry-consent', 'Your optional error-reporting consent choice.'],
  ['perpsx:settings', 'Wallet address and trading, notification, and display preferences.'],
  ['perpsx:audit-log', 'Up to 200 wallet-linked events: session open/renew/close, order place/cancel, position close, deposit, withdrawal, and settings updates.'],
  ['perpsx:accounts', 'Up to 20 account profiles containing address, label, role, and last-used time.'],
  ['perpsx:funding-ops:v1', 'Local progress and status for wallet funding operations.'],
  ['polyperp:perps-credentials', 'Polymarket API session credentials, stored in browser localStorage as plaintext. Anyone with access to this browser profile may be able to read them.'],
  ['polyperp:perps-account', 'Which Polymarket account your connected wallet trades as, so it is not looked up again on every visit.'],
  ['polyperp', 'The app persists the current token and user object through its client state store.'],
  ['perpsx:watchlist', 'Markets you starred on the Markets page.'],
  ['px_share_hide_amounts', 'Whether you chose to hide amounts on shared trade cards.'],
  ['px_builder_fee_dismissed:<builder>:<rate>', 'Whether you dismissed the optional builder-fee prompt for that builder and rate.'],
  ['sessionStorage', 'Short-lived per-order idempotency keys used to avoid duplicate order submissions; the storage-notice preference may also be kept here if localStorage is unavailable.'],
  ['px_rw_ref', 'Rewards only: a referral code from a link you opened, until you join Rewards.'],
  ['px_kol_first_touch (cookie)', 'An HttpOnly, signed first-touch campaign link identifier, valid for up to 30 days. It is used only to connect an optional Rewards signup to the KOL campaign link you opened.'],
  ['px_rw_synced:<address>', 'Rewards only: identifiers of up to 600 fills already sent to Rewards, so they are not sent twice.'],
  ['px_rw_session (cookie)', 'Rewards and sync only: an HttpOnly sign-in cookie holding your wallet address, valid for 30 days.'],
  ['px_chart_drawings:<market>, px_chart_indicators', 'Chart drawings and indicator choices.'],
  ['perpsx:price-alerts:v1', 'Your price alerts.'],
  ['px_twap_jobs', 'Progress of TWAP orders, so an interrupted one can be resumed.'],
  ['px_sync_meta', 'Sync only: when each synced item last changed on this device.'],
  ['px_rw_nonce (cookie)', 'Rewards only: a single-use sign-in challenge, valid for 10 minutes.'],
  ['px_fund_session (cookie)', 'Wallet funding only: an HttpOnly signed session, valid for 12 hours.'],
  ['px_fund_nonce (cookie)', 'Wallet funding only: a single-use sign-in challenge, valid for 10 minutes.'],
];

/** Read directly: the feature-flag helper is a client module. */
const flagOn = (v: string | undefined) => v === 'true' || v === '1';
const ANALYTICS_ON = flagOn(process.env.NEXT_PUBLIC_FF_ANALYTICS);
const ONRAMP_ON = flagOn(process.env.NEXT_PUBLIC_FF_CARD_ONRAMP);

export default function PrivacyPage() {
  return (
    <article className="max-w-[760px] text-sm text-text-muted leading-relaxed">
      <h1 className="text-3xl font-semibold text-white mb-2">Privacy Policy</h1>
      <p className="text-xs mb-8">Last updated: {PRIVACY_UPDATED}</p>
      <LegalContents items={[{ id: 'local-data', label: 'Data stored in your browser' }, { id: 'rewards', label: 'Rewards program' }, { id: 'email', label: 'Email alerts' }, { id: 'sync', label: 'Sync across devices' }, { id: 'activity', label: 'Activity on PerpsX' }, { id: 'third-parties', label: 'Third-party services' }, { id: 'network-data', label: 'Wallet and network data' }, { id: 'retention', label: 'Retention and deletion' }, { id: 'rights', label: 'Your choices' }, { id: 'changes', label: 'Changes and contact' }]} />
      <div className="space-y-7">
        <section id="local-data"><h2 className="text-white text-base font-medium mb-2">Data stored in your browser</h2><p>PerpsX stores the following data locally to operate the trading interface. This data is not uploaded to a PerpsX account database by these storage mechanisms. Browser storage is not encrypted by PerpsX. PerpsX also sets the first-party cookies listed here when you use Rewards, sync, wallet funding, or a KOL campaign link.</p>
          <div className="overflow-x-auto mt-4"><table className="w-full text-left text-xs"><thead><tr className="border-b border-border text-white"><th className="py-2 pr-4">Storage key</th><th className="py-2">Contents</th></tr></thead><tbody>{rows.map(([key, value]) => <tr key={key} className="border-b border-border/60 align-top"><th className="py-2 pr-4 font-mono font-normal text-text-muted">{key}</th><td className="py-2">{value}</td></tr>)}</tbody></table></div>
        </section>
        <section id="rewards"><h2 className="text-white text-base font-medium mb-2">Rewards program (optional)</h2><p>If you join PerpsX Rewards, PerpsX stores the following on its own server database: your wallet address, your referral code and who referred you, the fills your browser reports (trade ID, market, side, price, size, time, and whether you were the maker), and your points, achievements, and streak history. If you join after opening a KOL campaign link, we may also store the first-touch campaign, link and timestamp with your wallet address for aggregate campaign measurement. This is separate from member referrals and does not award campaign points. The public leaderboard shows a shortened form of your address and your points. You can leave Rewards in Settings, which deletes this data from the database.</p><p className="mt-2">This server database (also used for email alerts and sync) is a Postgres database hosted by Neon on Amazon Web Services in the us-east-1 region (Northern Virginia, United States). Daily backups of this database are kept in a private Cloudflare R2 storage bucket for up to 120 days, so data you delete is gone from backups once those copies expire, at most 120 days later.</p></section>
        <section id="email"><h2 className="text-white text-base font-medium mb-2">Email alerts (optional)</h2><p>If you add an email address in Settings → Alerts, PerpsX stores it on its server with your wallet address, the alerts you chose, and a record of which alerts were sent so none is sent twice. We email only after you confirm the address with the link we send. Emails are delivered by Resend. Price alerts are checked on our server against your synced alerts and public prices; liquidation warnings are sent when PerpsX, open on one of your devices, sees a position near liquidation. Every email has an unsubscribe link, and Remove in Settings deletes the address and its history.</p></section>
        <section id="sync"><h2 className="text-white text-base font-medium mb-2">Sync across devices (optional)</h2><p>If you turn on sync in Settings → Privacy, PerpsX stores your chart drawings, price alerts and indicator choices on its server under your wallet address, using the same sign-in cookie as Rewards. No trading credentials, keys or balances are synced. Turning sync off on a device keeps the server copy; &quot;Delete synced data&quot; removes it.</p></section>
        <section id="third-parties"><h2 className="text-white text-base font-medium mb-2">Third-party services</h2><p>Privy provides identity and embedded-wallet services. Polymarket provides market data, trading APIs, and WebSocket feeds. Neon hosts the PerpsX server database, and Cloudflare stores its backups. Sentry receives reports of errors that happen on PerpsX servers so we can fix them; before a report leaves our servers we remove IP addresses, cookies, request contents, wallet addresses, email addresses and keys, and these reports are not linked to you. Errors that happen in your browser are sent to Sentry only if you turn on optional error reporting.{ANALYTICS_ON ? ' Vercel counts page views without cookies; see the Cookie Policy.' : ''}{ONRAMP_ON ? ' If you buy USDC with a card, the payment partner shown in the purchase flow (MoonPay or Coinbase) collects your payment and identity details under its own terms; PerpsX does not receive them.' : ''} These providers process information under their own terms.</p></section>
        <section id="network-data"><h2 className="text-white text-base font-medium mb-2">Wallet and network data</h2><p>Your public wallet address and blockchain transactions are visible on the public Polygon network. PerpsX does not receive your wallet private key. Polymarket and your wallet provider handle their respective service data.</p></section>
        <section id="activity"><h2 className="text-white text-base font-medium mb-2">Activity on PerpsX</h2><p>To run and protect the service, PerpsX records what happens in the app on its server: when a wallet connects, when an order is placed, fails (with the error type), fills or is cancelled, when a position is closed, and deposits and withdrawals. Each record has the wallet address, the market, side and size, and the time. We do not record your IP address, device or browser details with these activity records. Page views are counted per hour without any address, cookie or identifier. If you open a KOL campaign link, PerpsX counts link requests by link and UTC day without storing IP addresses or device identifiers. For up to 30 days, a signed first-touch link identifier can be stored in an HttpOnly cookie. If you later join Rewards while signed in, PerpsX may associate your wallet address with that campaign for internal aggregate campaign reporting. This attribution is separate from user referrals and does not award points. Team members with admin access use these records to understand product and campaign performance. The team can restrict a wallet that abuses PerpsX: a restricted wallet cannot open new positions or use Rewards, sync or email alerts here, but can always close positions, withdraw, and download or delete its data. Restrictions, internal team notes about a wallet, and every team action are kept in an access-controlled audit log.</p>{/* TODO(counsel): confirm legal basis, jurisdiction requirements, and retention period for activity and campaign attribution. */}</section>
        <section id="retention"><h2 className="text-white text-base font-medium mb-2">Retention and deletion</h2><p>Browser data remains until it expires, is replaced, or you clear it in Settings or your browser. KOL campaign link attribution cookies expire after 30 days. When you leave Rewards or delete your account data, PerpsX removes your wallet-level campaign attribution; aggregate daily link counts do not identify a wallet. The audit log is capped at 200 entries. Clearing browser data may end your trading session and remove preferences or local records.</p></section>
        <section id="rights"><h2 className="text-white text-base font-medium mb-2">Your choices</h2><p>You can review or clear locally stored PerpsX data and change optional error-reporting consent in Settings. If you signed in with your wallet, Settings → Privacy also lets you download everything our server holds about your address (Rewards, email alerts, synced preferences, activity records and any KOL campaign attribution) and delete it. A restriction, if any, is kept after deletion so that it can still be enforced. You can also clear site data in your browser. On-chain records cannot be edited or deleted by PerpsX.</p></section>
        <section id="changes"><h2 className="text-white text-base font-medium mb-2">Changes and contact</h2><p>We may update this policy when the product or its data handling changes. The date above identifies the latest revision. For privacy questions, contact the PerpsX team through the channels listed on this site.</p>{/* TODO(maintainer): publish a monitored privacy contact address. */}</section>
      </div>
    </article>
  );
}
