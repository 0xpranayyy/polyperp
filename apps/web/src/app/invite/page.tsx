import { redirect } from 'next/navigation';
import InviteClient from './invite-client';
import { safeBetaReturnPath } from '@/lib/beta-return-path';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

export default async function InvitePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;

  const nextValue = Array.isArray(params.next) ? params.next[0] : params.next;
  const target = safeBetaReturnPath(nextValue);
  const destination = new URL(target, 'https://perpsx.invalid');
  // Creator links must show the verified invitation before sign-in. Direct
  // trade invitations retain their existing shortcut.
  if (params.source !== 'kol' && nextValue && (destination.pathname === '/trade' || destination.pathname.startsWith('/trade/'))) {
    const ref = Array.isArray(params.ref) ? params.ref[0] : params.ref;
    if (ref && ref.length <= 32) destination.searchParams.set('ref', ref);
    redirect(`${destination.pathname}${destination.search}`);
  }

  return <InviteClient />;
}
