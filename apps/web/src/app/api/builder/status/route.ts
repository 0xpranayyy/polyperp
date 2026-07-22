import { NextResponse } from 'next/server';
import { isBuilderConfigured, getBuilderCode } from '@/lib/server/builder';

/** Public status only — never returns the builder secret. */
export async function GET() {
  return NextResponse.json({
    attributionEnabled: isBuilderConfigured(),
    builderCode: getBuilderCode(),
  });
}
