import { NextResponse } from 'next/server';
import { isGaslessConfigured } from '@/lib/server/relayer';

/** Public status only — never returns the relayer key. */
export async function GET() {
  return NextResponse.json({
    gaslessEnabled: isGaslessConfigured(),
  });
}
