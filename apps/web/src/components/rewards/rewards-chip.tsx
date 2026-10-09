'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { Crown } from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import { useRewardsStore } from '@/lib/rewards-client';
import { TIER_COLORS, fmtPts } from './rewards-sections';

/** Header pill: tier + lifetime points. Hidden unless the connected wallet is the rewards account. */
export function RewardsChip({ className }: { className?: string }) {
  const { user } = usePrivy();
  const profile = useRewardsStore((s) => s.profile);
  const status = useRewardsStore((s) => s.status);
  const connected = user?.wallet?.address?.toLowerCase();
  if (status !== 'joined' || !profile || profile.address !== connected) return null;
  const color = TIER_COLORS[profile.tier.tier];
  return (
    <Link
      href="/rewards"
      aria-label={`Rewards: ${profile.tier.label} tier, ${fmtPts(profile.lifetimePoints)} points`}
      className={clsx(
        'items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-medium tabular-nums transition-colors hover:bg-surface-2',
        className,
      )}
      style={{ borderColor: `${color}55`, color }}
    >
      <Crown aria-hidden="true" size={13} />
      <span className="text-white">{fmtPts(profile.lifetimePoints)}</span>
      <span className="text-text-dim">pts</span>
    </Link>
  );
}
