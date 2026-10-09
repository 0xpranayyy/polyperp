'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePrivy } from '@privy-io/react-auth';
import { Crown, Gift, Medal, Sparkles, Target } from 'lucide-react';
import { Button, Card, EmptyState } from '@/components/ui';
import { WalletConnectButton } from '@/components/wallet-connect-button';
import {
  AchievementsGrid, HowPointsWork, Leaderboard, QuestsCard, RecentActivity, ReferralCard, RewardsHero, RewardsHowItWorks, RewardsSkeleton,
  RewardsStatsStrip,
} from '@/components/rewards/rewards-sections';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { pendingReferral, rewardsApi, rewardsEnabled, RewardsApiError, useRewardsStore } from '@/lib/rewards-client';
import { pushToast } from '@/lib/toast-store';

const PERKS = [
  { icon: Sparkles, title: 'Points on every trade', body: 'Earn points for the volume you trade on PerpsX, with a bonus for maker fills.' },
  { icon: Crown, title: 'Climb five tiers', body: 'Bronze to Diamond. Higher tiers earn a bigger multiplier on future volume.' },
  { icon: Target, title: 'Quests and streaks', body: 'Three fresh daily quests, plus streak bonuses for trading days in a row.' },
  { icon: Medal, title: 'Achievements', body: 'Unlock badges for milestones like your first maker fill or $100k in volume.' },
  { icon: Gift, title: 'Invite traders', body: 'Share your link and earn a share of the points your referrals earn.' },
];

function JoinPanel() {
  const { authenticated } = usePrivy();
  const { address, walletClient, walletLoading, walletFailed } = usePolymarketWalletClient();
  const status = useRewardsStore((s) => s.status);
  const sessionAddress = useRewardsStore((s) => s.address);
  const refresh = useRewardsStore((s) => s.refresh);
  const [busy, setBusy] = useState(false);
  const referral = typeof window === 'undefined' ? null : pendingReferral();
  const otherWallet = !!sessionAddress && !!address && sessionAddress !== address.toLowerCase();

  const join = async () => {
    if (!walletClient || !address) return;
    setBusy(true);
    try {
      let joined = false;
      if (status !== 'unjoined' || otherWallet) {
        joined = (await rewardsApi.signIn(walletClient, address)).joined;
      }
      if (!joined) {
        const res = await rewardsApi.join({ referralCode: pendingReferral() });
        if (res.created) pushToast('Welcome to PerpsX Rewards. Your fills now earn points.', 'success');
      }
      await refresh({ force: true });
    } catch (err) {
      const rejected = err instanceof Error && /reject|denied|cancel/i.test(err.message);
      pushToast(
        rejected ? 'Signature cancelled. Rewards were not activated.'
          : err instanceof RewardsApiError ? `Could not join rewards (${err.code}).` : 'Could not join rewards. Try again.',
        rejected ? 'info' : 'error',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="relative overflow-hidden gradient-border !p-0">
      <div aria-hidden="true" className="absolute -top-32 left-1/2 -translate-x-1/2 w-[36rem] h-72 rounded-full blur-3xl opacity-20 bg-brand" />
      <div className="relative px-5 py-10 sm:px-10 sm:py-14 text-center">
        <p className="text-micro uppercase tracking-[var(--tracking-eyebrow)] text-brand mb-3">PerpsX Rewards · Beta</p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-[var(--tracking-display)]">Every trade earns points.</h1>
        <p className="text-sm text-text-muted mt-3 max-w-lg mx-auto">
          Climb tiers, complete daily quests, keep your streak alive and race the weekly leaderboard. Joining takes one free
          wallet signature, with no transaction and no gas.
        </p>
        {referral && <p className="text-xs text-brand mt-3">Referral code {referral} will be applied when you join.</p>}
        <div className="mt-6 flex flex-col items-center gap-2">
          {!authenticated ? (
            <WalletConnectButton label="Connect wallet to join" />
          ) : (
            <Button onClick={join} loading={busy || walletLoading} disabled={!walletClient || busy}>
              {status === 'unjoined' && !otherWallet ? 'Join Rewards' : 'Sign in & join Rewards'}
            </Button>
          )}
          {walletFailed && <p className="text-xs text-red">Your wallet did not respond. Reconnect it and try again.</p>}
          {otherWallet && <p className="text-xs text-text-dim">Rewards is signed in with a different wallet. Sign in with this one to switch.</p>}
        </div>
        <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-left">
          {PERKS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="rounded-[var(--radius-control)] border border-glass-border bg-glass p-4">
              <Icon aria-hidden="true" size={18} className="text-brand mb-2" />
              <p className="text-sm font-medium">{title}</p>
              <p className="text-xs text-text-dim mt-1">{body}</p>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

export default function RewardsPage() {
  const { authenticated, user } = usePrivy();
  const status = useRewardsStore((s) => s.status);
  const profile = useRewardsStore((s) => s.profile);
  const sessionAddress = useRewardsStore((s) => s.address);
  const refresh = useRewardsStore((s) => s.refresh);
  const connected = user?.wallet?.address?.toLowerCase() ?? null;

  useEffect(() => { void refresh(); }, [refresh, authenticated]);

  if (!rewardsEnabled() || status === 'disabled') {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-16">
        <EmptyState title="Rewards are not available yet" description="Check back soon." />
      </div>
    );
  }

  const showProfile = status === 'joined' && profile && (!connected || connected === sessionAddress);

  return (
    <div className="max-w-[1200px] mx-auto px-4 py-8 pb-24 md:pb-8 animate-fade-in space-y-4">
      {showProfile ? (
        <>
          <h1 className="sr-only">Rewards</h1>
          <RewardsHero profile={profile} />
          <RewardsStatsStrip profile={profile} />
          <div className="grid gap-4 lg:grid-cols-2">
            <QuestsCard profile={profile} />
            <ReferralCard profile={profile} />
          </div>
          <AchievementsGrid profile={profile} />
          <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
            <Leaderboard />
            <RecentActivity profile={profile} />
          </div>
          <HowPointsWork />
          <p className="text-xs text-text-dim text-center">
            Signed in to Rewards as <span className="font-mono">{profile.address.slice(0, 6)}…{profile.address.slice(-4)}</span>.
            You can leave Rewards and delete its data in <Link href="/settings" className="underline hover:text-white">Settings</Link>.
          </p>
        </>
      ) : status === 'unknown' || status === 'loading' ? (
        <RewardsSkeleton />
      ) : status === 'error' ? (
        <Card><EmptyState title="Rewards are temporarily unavailable" description="Your points are safe. Try again in a moment."
          action={<Button variant="secondary" size="sm" onClick={() => void refresh({ force: true })}>Retry</Button>} /></Card>
      ) : (
        <>
          <JoinPanel />
          <RewardsHowItWorks />
          <Leaderboard />
          <HowPointsWork />
        </>
      )}
    </div>
  );
}
