import { NextResponse } from 'next/server';
import { getRelayerCredentials } from '@/lib/server/relayer';

/**
 * Returns relayer headers for gasless wallet/deposit txs.
 * Keys stay server-side; the browser SDK calls this when authorizing relayer requests.
 */
export async function GET() {
  const creds = getRelayerCredentials();
  if (!creds) {
    return NextResponse.json({ error: 'Gasless relayer not configured' }, { status: 503 });
  }

  return NextResponse.json({
    RELAYER_API_KEY: creds.key,
    RELAYER_API_KEY_ADDRESS: creds.address,
  });
}
