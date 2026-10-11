import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import { REWARDS_CONFIG } from '@polyperp/shared';
import { LegalContents } from '../legal-contents';

export const metadata: Metadata = pageMetadata({ title: 'Rewards Terms', description: 'The rules of the PerpsX Rewards beta: how points are earned and checked, referrals, eligibility and changes to the program.', path: '/legal/rewards' });

const H2 = 'text-white text-base font-medium mb-2';

export default function RewardsTermsPage() {
  return (
    <article className="max-w-[760px] text-sm text-text-muted leading-relaxed">
      <h1 className="text-3xl font-semibold text-white mb-2">Rewards Terms</h1>
      <p className="text-xs mb-8">Terms for the PerpsX Rewards beta.</p>{/* TODO(counsel): review before the program is enabled publicly. */}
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
        <section id="earning"><h2 className={H2}>Earning points</h2><p>You earn points for trading volume on PerpsX (currently 1 point per ${REWARDS_CONFIG.usdPerPoint} of notional, with a bonus for maker fills and a daily cap), daily quests, achievements, trading streaks, and referrals. Rates, caps, tiers, and activities are shown on the Rewards page and may change. Joining is optional and requires a free wallet signature; it does not send a transaction.</p></section>
        <section id="verification"><h2 className={H2}>How fills are checked</h2><p>While PerpsX is open, your browser reports your own fills to PerpsX. Each reported fill is compared against Polymarket&apos;s public trade record by trade ID, price, size, and time before it earns points. Each side of a trade can earn points for one account only. Fills older than seven days, liquidations, and settlements do not earn points. The public record does not identify traders, so this check cannot prove that a fill was yours.</p></section>
        <section id="abuse"><h2 className={H2}>Fair use</h2><p>Do not claim fills that are not yours, trade with yourself or with accounts you control to generate points, create multiple accounts or referrals to farm points, or interfere with the program. PerpsX may withhold, remove, or reset points, remove accounts from the leaderboard, or end participation where it reasonably suspects abuse.</p></section>
        <section id="changes"><h2 className={H2}>Changes and ending the program</h2><p>The program is in beta. PerpsX may change its rules, reset seasons or balances, or end the program at any time.</p>{/* TODO(counsel): notice period and governing terms. */}</section>
        <section id="data"><h2 className={H2}>Your data</h2><p>Rewards stores your wallet address, referral relationship, the fills you report, and your points history on a PerpsX server. The public leaderboard shows a shortened form of your address. You can leave Rewards in Settings at any time, which deletes this data. See the Privacy Policy for details.</p></section>
        <section id="eligibility"><h2 className={H2}>Eligibility</h2><p>Rewards is available only where use of PerpsX and Polymarket is permitted for you.</p>{/* TODO(counsel): jurisdictional eligibility, age requirements, and tax treatment. */}</section>
      </div>
    </article>
  );
}
