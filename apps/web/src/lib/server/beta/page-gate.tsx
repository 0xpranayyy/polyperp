import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { BETA_SESSION_COOKIE, readBetaSession } from './auth';
import { betaAccess } from './service';
import { rewardsDb } from '../rewards/postgres';

/** Server-side gate for account layouts. The public trading terminal stays browsable. */
export async function BetaPageGate({ children, allowRecovery = false, allowPublicBrowse = false }: { children: ReactNode; allowRecovery?: boolean; allowPublicBrowse?: boolean }) {
  if (allowPublicBrowse) return children;

  const token = (await cookies()).get(BETA_SESSION_COOKIE)?.value;
  const userId = await readBetaSession(token);
  if (!userId) {
    const originalPath = (await headers()).get('x-perpsx-original-path') ?? '/trade/6';
    redirect(`/invite?signin=1&next=${encodeURIComponent(originalPath)}`);
  }
  let access;
  try { access = await betaAccess(await rewardsDb(), userId); }
  catch { redirect('/invite?error=beta_unavailable'); }
  if (!access.entitled && !(allowRecovery && access.recoveryOnly)) redirect(access.recoveryOnly ? '/beta/recovery' : '/invite');
  return children;
}
