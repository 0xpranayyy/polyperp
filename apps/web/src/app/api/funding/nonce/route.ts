import { NextResponse } from 'next/server';
import { FUND_NONCE_COOKIE, fundCookieOptions, issueFundNonce, walletSetupEnabled } from '@/lib/server/funding/auth';

export const runtime = 'nodejs';

export async function GET() {
  if (!walletSetupEnabled()) return NextResponse.json({ error: 'not_available' }, { status: 404 });
  const { nonce, token } = await issueFundNonce();
  const res = NextResponse.json({ nonce }, { headers: { 'Cache-Control': 'no-store' } });
  res.cookies.set(FUND_NONCE_COOKIE, token, fundCookieOptions(10 * 60));
  return res;
}
