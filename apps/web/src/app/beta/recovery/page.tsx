import Link from 'next/link';
import { ArrowDownToLine, ArrowUpRight, ShieldAlert } from 'lucide-react';
import { Card, Button } from '@/components/ui';
import { BetaRecoveryActions } from '@/components/beta-recovery-actions';
import { TradingSessionsSettings } from '@/components/trading-sessions-settings';
import { cookies } from 'next/headers';
import { BETA_SESSION_COOKIE, readBetaSession } from '@/lib/server/beta/auth';
import { betaAccess } from '@/lib/server/beta/service';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import type { Metadata } from 'next';
import { PRIVATE_PAGE } from '@/lib/seo';

export const metadata: Metadata = { ...PRIVATE_PAGE, title: 'Account recovery' };

export default async function BetaRecoveryPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const params = await searchParams;
  const sessionLimit = params.reason === 'session_limit';
  const sessionRejected = params.reason === 'session_rejected';
  let inviteRequired = false;
  try {
    const token = (await cookies()).get(BETA_SESSION_COOKIE)?.value;
    const userId = await readBetaSession(token);
    if (userId) inviteRequired = (await betaAccess(await rewardsDb(), userId)).inviteRequired;
  } catch { /* Recovery controls remain visible if the status check is temporarily unavailable. */ }
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl items-center px-4 py-12">
      <Card className="w-full space-y-5 !p-6 sm:!p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-300/[0.08] text-amber-200"><ShieldAlert size={19} aria-hidden="true" /></div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-200">Account recovery</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{sessionLimit ? 'Trading session limit reached' : sessionRejected ? 'Trading session could not be registered' : inviteRequired ? 'Invite required' : 'Account recovery'}</h1>
          <p className="mt-2 text-sm leading-6 text-text-muted">{sessionLimit
            ? 'Polymarket rejected the normal PerpsX trading-session request because this account has no labelled proxy slots left. You are now in recovery; no session was revoked and no funds or positions were changed.'
            : sessionRejected
              ? 'Polymarket rejected the request to create a trading session (HTTP 422). This can happen when the account’s labelled proxy slots are full, including expired proxies. Start by reviewing the full credential list; PerpsX will not remove anything without your selection and owner-wallet signature.'
            : inviteRequired
              ? 'This account needs an access invite before it can open or increase positions. You can still review your account, cancel open orders, reduce or close positions, and withdraw available funds.'
              : 'PerpsX access is no longer active. You cannot open or increase positions. You can still review your account, cancel open orders, reduce or close positions, and withdraw available funds.'}</p>
        </div>
        {inviteRequired && <Button asChild variant="secondary" className="w-full"><Link href="/invite">Redeem an invite code</Link></Button>}
        <div className="grid gap-2 sm:grid-cols-2">
          <Button asChild><Link href="/portfolio">Review positions</Link></Button>
          <Button asChild variant="secondary"><Link href="/wallet?mode=withdraw"><ArrowDownToLine size={14} aria-hidden="true" />Withdraw funds</Link></Button>
        </div>
        <BetaRecoveryActions />
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Trading session recovery</h2>
          <p className="text-xs leading-5 text-text-muted">{sessionLimit
            ? 'Choose “Find all Polymarket sessions” and sign to load the list. Delete an expired key or replace an active PerpsX session you recognize. Removing a key and registering the replacement each require a separate wallet signature.'
            : sessionRejected
              ? 'First choose “Find all Polymarket sessions.” Sign the unlabelled recovery-proxy request, then inspect the returned labels and expiry times. If an expired proxy is listed, select only the one you intend to delete and approve its separate wallet signature. Then register a new PerpsX session. If discovery itself fails, the error names whether creation or list retrieval failed.'
            : 'If Polymarket says this wallet has too many sessions, review and replace one session here. You do not need another device if you have the session-list response to paste below.'}</p>
          <TradingSessionsSettings recoveryOnly prioritizeFullDiscovery={sessionLimit || sessionRejected} />
        </section>
        <p className="text-xs leading-5 text-text-dim">PerpsX controls access to this app. You can also reach Polymarket directly for account support.</p>
        <a className="inline-flex items-center gap-1 text-xs text-text-muted underline-offset-2 hover:text-white hover:underline" href="https://polymarket.com/perps" target="_blank" rel="noreferrer">Open Polymarket Perps<ArrowUpRight size={12} aria-hidden="true" /></a>
      </Card>
    </main>
  );
}
