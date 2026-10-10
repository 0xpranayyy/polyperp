import { NextResponse } from 'next/server';
import { walletSetupEnabled } from '@/lib/server/funding/auth';

/** Whether PerpsX can create and fund Polymarket Deposit Wallets (gasless). No secrets. */
export async function GET() {
  return NextResponse.json({ walletSetupEnabled: walletSetupEnabled() }, { headers: { 'Cache-Control': 'no-store' } });
}
