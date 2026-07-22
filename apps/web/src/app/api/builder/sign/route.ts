import { NextRequest, NextResponse } from 'next/server';
import { buildHmacSignature } from '@polymarket/client';
import { getBuilderCredentials } from '@/lib/server/builder';

/**
 * Remote signer for `remoteBuilderSigning` (@polymarket/client). The browser
 * client posts { method, path, body } for each outgoing request; this route
 * signs it with the server-only Builder secret and returns the POLY_BUILDER_*
 * headers the SDK attaches, attributing the request to the PerpsX builder
 * profile. The secret itself never leaves the server.
 */
export async function POST(request: NextRequest) {
  const creds = getBuilderCredentials();
  if (!creds) {
    return NextResponse.json({ error: 'Builder attribution not configured' }, { status: 503 });
  }

  let payload: { method?: unknown; path?: unknown; body?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { method, path, body } = payload;
  if (typeof method !== 'string' || typeof path !== 'string') {
    return NextResponse.json({ error: 'method and path are required' }, { status: 400 });
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await buildHmacSignature(
    creds.secret,
    timestamp,
    method,
    path,
    typeof body === 'string' ? body : undefined,
  );

  return NextResponse.json({
    POLY_BUILDER_API_KEY: creds.key,
    POLY_BUILDER_PASSPHRASE: creds.passphrase,
    POLY_BUILDER_SIGNATURE: signature,
    POLY_BUILDER_TIMESTAMP: `${timestamp}`,
  });
}
