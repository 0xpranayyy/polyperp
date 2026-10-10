import { NextResponse } from 'next/server';
import { walletSetupEnabled } from '@/lib/server/funding/auth';
import { readOpsFlags } from '@/lib/server/ops';

/** Whether PerpsX can create and fund Polymarket Deposit Wallets (gasless). No secrets. */
export async function GET() {
  // Paused still reports enabled, so new users wait for setup instead of
  // falling back to trading as their bare wallet.
  return NextResponse.json({ walletSetupEnabled: walletSetupEnabled(), paused: (await readOpsFlags()).walletSetupPaused }, { headers: { 'Cache-Control': 'no-store' } });
}
