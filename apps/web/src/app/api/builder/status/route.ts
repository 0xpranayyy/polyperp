import { NextResponse } from 'next/server';
import { isBuilderConfigured, getBuilderCode } from '@/lib/server/builder';
import { readBuilderFee } from '@/lib/server/builder-fee';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Public status only — never returns the builder secret. `perpsFee` is null
 * unless the PerpsX builder fee is switched on and Polymarket accepts it; its
 * fields (builder address, rate) are public and shown to traders before they
 * approve.
 */
export async function GET() {
  const fee = await readBuilderFee();
  return NextResponse.json(
    {
      builderCredentialsConfigured: isBuilderConfigured(),
      builderCode: getBuilderCode(),
      perpsFee: fee.active,
      perpsFeeRequired: fee.required,
      // A small, non-secret reason makes a disabled Perps attribution setup
      // diagnosable without exposing fee credentials or other environment.
      perpsFeeStatus: fee.off,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
