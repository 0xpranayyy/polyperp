import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import { REWARDS_CONFIG } from '@polyperp/shared';
import { LegalContents } from '../legal-contents';

export const metadata: Metadata = pageMetadata({ title: 'Rewards Terms', description: 'PerpsX Rewards program rules, points, referrals, eligibility and changes.', path: '/legal/rewards' });

const H2 = 'text-white text-base font-medium mb-2';

export default function RewardsTermsPage() {
  return (
    <article className="max-w-[760px] text-sm text-text-muted leading-relaxed">
      <h1 className="text-3xl font-semibold text-white mb-2">Rewards Terms</h1>
      <p className="text-xs mb-8">Rewards scoring is limited to fills confirmed by Polymarket builder receipts. Every order requires PerpsX builder attribution. Opening or increasing positions also requires the fee approval shown in the order flow. Declining or revoking approval pauses opening or increasing orders; reduce-only orders still require the tagged session, and cancellations remain available.</p>{/* TODO(counsel): review eligibility, notice and governing terms before enabling public Rewards scoring. */}
      <LegalContents items={[
        { id: 'nature', label: 'What points are' },
        { id: 'earning', label: 'Earning points' },
        { id: 'verification', label: 'How fills are checked' },
        { id: 'abuse', label: 'Fair use' },
        { id: 'changes', label: 'Changes and ending the program' },
        { id: 'data', label: 'Your data' },
        { id: 'eligibility', label: 'Eligibility' },
      ]} />
      <div className="space-y-7">
        <section id="nature"><h2 className={H2}>What points are</h2><p>PerpsX Rewards points measure activity on PerpsX. Points have no cash or monetary value. They are not a token, security, currency, or claim against PerpsX or Polymarket, and they cannot be bought, sold, transferred, or exchanged. PerpsX has not promised that points will be converted into anything in the future.</p></section>
        <section id="earning"><h2 className={H2}>Earning points</h2><p>Qualifying trades earn points only after an authenticated Polymarket builder receipt is indexed and matched to your Rewards account. Every order requires PerpsX attribution. Opening or increasing exposure also requires approval of the fee shown before trading. If you decline or revoke approval, opening or increasing orders pause; reduce-only orders still require the tagged session, and cancellations remain available. Trades without an attributed receipt do not earn points. The program rules provide 1 point per ${REWARDS_CONFIG.usdPerPoint} of eligible notional, with a maker bonus and a daily cap, plus daily quests, achievements, streaks, and referrals. Rates, caps, tiers, and activities may change. Joining is optional and requires a free wallet signature; it does not send a transaction.</p></section>
        <section id="verification"><h2 className={H2}>How fills are checked</h2><p>PerpsX reads Polymarket builder earnings receipts from its restricted read-only receipt database. Each receipt includes a stable earning ID, trade ID, and trader wallet fingerprint; PerpsX deduplicates on the earning ID and scores only receipts matching your Rewards wallet. The public trade tape alone cannot prove fill ownership. Fills older than seven days, liquidations, and settlements do not qualify.</p></section>
        <section id="abuse"><h2 className={H2}>Fair use</h2><p>Do not claim fills that are not yours, trade with yourself or with accounts you control to generate points, create multiple accounts or referrals to farm points, or interfere with the program. PerpsX may withhold, remove, or reset points, remove accounts from the leaderboard, or end participation where it reasonably suspects abuse.</p></section>
        <section id="changes"><h2 className={H2}>Changes and ending the program</h2><p>PerpsX may change or end the program, including its point rates, tiers, seasons, and activities, subject to applicable law and any notice required.</p>{/* TODO(counsel): notice period and governing terms. */}</section>
        <section id="data"><h2 className={H2}>Your data</h2><p>Rewards stores your wallet address, referral relationship, the fills you report, and your points history on a PerpsX server. The public leaderboard shows a shortened form of your address. You can leave Rewards in Settings at any time, which deletes this data. See the Privacy Policy for details.</p></section>
        <section id="eligibility"><h2 className={H2}>Eligibility</h2><p>Rewards is available only where use of PerpsX and Polymarket is permitted for you.</p>{/* TODO(counsel): jurisdictional eligibility, age requirements, and tax treatment. */}</section>
      </div>
    </article>
  );
}
