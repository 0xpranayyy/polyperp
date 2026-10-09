'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { Crown } from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import { useRewardsStore } from '@/lib/rewards-client';
import { TIER_COLORS, fmtPts } from './rewards-sections';

const R = 9;
const C = 2 * Math.PI * R;

/** Header pill: tier ring + lifetime points. Hidden unless the connected wallet is the rewards account. */
export function RewardsChip({ className }: { className?: string }) {
  const { user } = usePrivy();
  const profile = useRewardsStore((s) => s.profile);
  const status = useRewardsStore((s) => s.status);
  const connected = user?.wallet?.address?.toLowerCase();
  if (status !== 'joined' || !profile || profile.address !== connected) return null;
  const { tier } = profile;
  const color = TIER_COLORS[tier.tier];
  const next = tier.next ? `${fmtPts(tier.pointsToNext)} points to ${tier.next.label}` : 'top tier';
  return (
    <Link
      href="/rewards"
      aria-label={`Rewards: ${tier.label} tier, ${fmtPts(profile.lifetimePoints)} points, ${next}`}
      title={tier.next ? `${tier.label} · ${fmtPts(tier.pointsToNext)} pts to ${tier.next.label}` : `${tier.label} · top tier`}
      className={clsx(
        'items-center gap-1.5 h-8 pl-1 pr-2.5 rounded-full border border-white/[0.08] text-xs font-medium tabular-nums transition-colors hover:bg-white/[0.05] hover:border-white/[0.14]',
        className,
      )}
    >
      {/* Progress ring to the next tier around the tier crown. */}
      <span className="relative flex h-6 w-6 items-center justify-center" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="absolute inset-0 -rotate-90">
          <circle cx="12" cy="12" r={R} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="2.5" />
          <circle cx="12" cy="12" r={R} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round"
            strokeDasharray={C} strokeDashoffset={C * (1 - tier.progress)} className="transition-[stroke-dashoffset] duration-700" />
        </svg>
        <Crown size={10} style={{ color }} />
      </span>
      <span className="text-white">{fmtPts(profile.lifetimePoints)}</span>
      <span className="text-text-dim">pts</span>
    </Link>
  );
}
