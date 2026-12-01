'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePrivy } from '@privy-io/react-auth';
import { Button, Card, EmptyState, PageHeader } from '@/components/ui';
import { WalletConnectButton } from '@/components/wallet-connect-button';
import {
  AchievementsGrid, HowPointsWork, Leaderboard, QuestsCard, RecentActivity, RewardsHero, RewardsHowItWorks, RewardsSkeleton,
  RewardsStatsStrip,
} from '@/components/rewards/rewards-sections';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { useBetaClientStatus } from '@/lib/beta-client';
import { captureReferral, clearReferral, pendingReferral, rewardsApi, rewardsEnabled, RewardsApiError, useRewardsStore } from '@/lib/rewards-client';
import { pushToast } from '@/lib/toast-store';

function JoinPanel() {
  const { authenticated } = usePrivy();
  const { address, walletClient, walletLoading, walletFailed } = usePolymarketWalletClient();
  const status = useRewardsStore((s) => s.status);
  const sessionAddress = useRewardsStore((s) => s.address);
  const refresh = useRewardsStore((s) => s.refresh);
  const [busy, setBusy] = useState(false);
  const [referral, setReferral] = useState<string | null>(null);
  const otherWallet = !!sessionAddress && !!address && sessionAddress !== address.toLowerCase();

  useEffect(() => {
    captureReferral(window.location.search);
    setReferral(pendingReferral());
  }, []);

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
        if (res.created) {
          if (res.referralResult === 'invalid') pushToast('You joined Rewards, but that referral code was not recognized. No referral attribution was applied.', 'info');
          else if (res.referralResult === 'self') pushToast('You joined Rewards. Your own referral link was not applied.', 'info');
          else pushToast('Welcome to PerpsX Rewards.', 'success');
        }
      }
      // A successfully authenticated existing account cannot accept this code;
      // clear it too, so it cannot leak to another wallet on this browser.
      clearReferral();
      setReferral(null);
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
    <Card className="!p-6 sm:!p-8">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">PerpsX Rewards</h1>
      <p className="mt-3 max-w-xl text-text-muted">
        Trading-volume points, quests, achievements and trading-based referral credits are temporarily paused while we finish matching fills to the account that traded. Joining takes one wallet signature. No transaction, no gas.
      </p>
      {referral && <p className="mt-3 text-sm text-text-muted">Referral code <span className="font-mono text-white">{referral}</span> will be applied when you join.</p>}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {!authenticated ? (
          <WalletConnectButton label="Connect wallet to join" />
        ) : (
          <Button onClick={join} loading={busy || walletLoading} disabled={!walletClient || busy}>
            {status === 'unjoined' && !otherWallet ? 'Join Rewards' : 'Sign in & join Rewards'}
          </Button>
        )}
        <Link href="/legal/rewards" className="text-sm text-text-muted underline decoration-white/25 underline-offset-4 hover:text-white">Rewards terms</Link>
      </div>
      <p className="mt-4 text-xs text-text-dim">Joining stores your wallet address, verified PerpsX-attributed receipt fills and points on a PerpsX server. Leave Rewards from Settings to delete them.</p>
      {walletFailed && <p className="mt-3 text-xs text-red">Your wallet did not respond. Reconnect it and try again.</p>}
      {otherWallet && <p className="mt-3 text-xs text-text-dim">Rewards is signed in with a different wallet. Sign in with this one to switch.</p>}
    </Card>
  );
}

export default function RewardsPage() {
  const { authenticated, user } = usePrivy();
  const betaStatus = useBetaClientStatus();
  const recoveryOnly = betaStatus === 'recovery_only';
  const status = useRewardsStore((s) => s.status);
  const profile = useRewardsStore((s) => s.profile);
  const sessionAddress = useRewardsStore((s) => s.address);
  const refresh = useRewardsStore((s) => s.refresh);
  const connected = user?.wallet?.address?.toLowerCase() ?? null;
const receiptSyncEnabled = process.env.NEXT_PUBLIC_REWARDS_FILL_SYNC_ENABLED === 'true';

  useEffect(() => { void refresh({ force: true }); }, [refresh, authenticated]);

  if (!rewardsEnabled() || status === 'disabled') {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-16">
        <EmptyState title="Rewards are not available yet" description="Check back soon." />
      </div>
    );
  }

  const showProfile = status === 'joined' && profile && (!connected || connected === sessionAddress);

  return (
    <div className="max-w-[1200px] mx-auto px-4 pt-5 sm:pt-8 pb-0 md:pb-8 animate-fade-in space-y-4">
      <div role="status"><Card className="border-amber-300/20 bg-amber-300/[0.04] text-sm text-amber-100">{receiptSyncEnabled ? 'Only PerpsX trades with Polymarket authenticated builder receipts can earn points, complete quests or achievements, and generate trading-based referral credits. Receipt availability may be delayed; trades without an approved PerpsX builder fee are not attributed.' : 'Rewards scoring is temporarily paused while authenticated builder receipt sync is configured. Existing Rewards history is retained and has not been recalculated.'}</Card></div>
      {recoveryOnly && <div role="status"><Card className="border-amber-300/20 bg-amber-300/[0.04] text-sm text-amber-100">PerpsX trading access is not active. Your Rewards history remains available to view, but new fills and referrals will not earn points.</Card></div>}
      {showProfile ? (
        <>
          <PageHeader title="Rewards" eyebrow="Account" description="Points, tier progress, achievements and trading activity." />
          <RewardsHero profile={profile} />
          {process.env.NEXT_PUBLIC_AFFILIATES_ENABLED === 'true' && <Link href="/affiliates" className="inline-flex text-sm text-accent underline underline-offset-4">Open affiliate workspace</Link>}
          <RewardsStatsStrip profile={profile} />
          <div>
            <QuestsCard profile={profile} />
          </div>
          <AchievementsGrid profile={profile} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.5fr_1fr]">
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
          {recoveryOnly ? (
            <Card><EmptyState title="Rewards is read-only" description="This account has no Rewards profile to show. Active PerpsX trading access is required to join." /></Card>
          ) : (
            <>
              <JoinPanel />
              <RewardsHowItWorks />
              <Leaderboard />
              <HowPointsWork />
            </>
          )}
        </>
      )}
    </div>
  );
}
