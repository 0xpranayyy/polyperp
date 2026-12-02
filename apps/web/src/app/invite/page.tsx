import { redirect } from 'next/navigation';
import InviteClient from './invite-client';
import { safeBetaReturnPath } from '@/lib/beta-return-path';
import { currentBetaMode } from '@/lib/server/beta/service';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

export default async function InvitePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  let mode: 'PUBLIC' | 'INVITE_ONLY' | undefined;
  try { mode = await currentBetaMode(await rewardsDb()); } catch { /* Preserve the existing recovery page if mode is unavailable. */ }

  if (mode === 'PUBLIC') {
    const nextValue = Array.isArray(params.next) ? params.next[0] : params.next;
    const target = safeBetaReturnPath(nextValue);
    const destination = new URL(target, 'https://perpsx.invalid');
    if (destination.pathname === '/trade' || destination.pathname.startsWith('/trade/')) {
      const ref = Array.isArray(params.ref) ? params.ref[0] : params.ref;
      if (ref && ref.length <= 32) destination.searchParams.set('ref', ref);
      redirect(`${destination.pathname}${destination.search}`);
    }
  }

  return <InviteClient />;
}
