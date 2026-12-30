import { IndeterminateResultError } from '../retry';
import type { AttemptState } from '../server/funding/attempts';
import {
  clearDirectFundingAttempt,
  getDirectFundingAttempt,
  saveDirectFundingAttempt,
  type DirectFundingAttempt,
} from './funding';

export async function restoreAttempts(wallet: string) {
  const res = await fetch('/api/funding/attempts?wallet=' + encodeURIComponent(wallet), { cache: 'no-store' });
  if (!res.ok) throw new Error('Funding history unavailable');
  const { attempts } = (await res.json()) as { attempts: (DirectFundingAttempt & { started: string })[] };
  for (const row of attempts) {
    const local = getDirectFundingAttempt(wallet, row.kind);
    if (row.wallet.toLowerCase() !== wallet.toLowerCase() || (local && local.id !== row.id)) continue;
    const { started, ...attempt } = row;
    saveDirectFundingAttempt({
      ...attempt,
      startedAt: Number(started),
      reference: row.reference || local?.reference,
    });
  }
  return attempts.filter((a) => a.wallet.toLowerCase() === wallet.toLowerCase() && a.intent);
}

type Handoff = Omit<DirectFundingAttempt, 'kind'> & { kind: 'handoff'; id: string; intent: string };
export async function journal(attempt: DirectFundingAttempt | Handoff, state: AttemptState) {
  if (state === 'submitted' && attempt.kind !== 'handoff') {
    try {
      saveDirectFundingAttempt(attempt);
    } catch {
      /* Persist the signed reference remotely even if device storage filled up. */
    }
  }
  if (attempt.id) {
    const res = await fetch('/api/funding/attempts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...attempt, state }),
      keepalive: true,
    }).catch(() => null);
    if (!res?.ok) {
      if (state === 'reserved')
        throw new Error('Could not reserve this transfer. Check pending activity before trying again.');
      throw new IndeterminateResultError('Saving transfer status', new Error('Check account activity'));
    }
  }
  if (state === 'submitted' || attempt.kind === 'handoff') return;
  if (state === 'reserved') {
    try {
      saveDirectFundingAttempt(attempt);
    } catch (error) {
      await journal(attempt, 'cancelled');
      throw error;
    }
  } else if (getDirectFundingAttempt(attempt.wallet, attempt.kind)?.id === attempt.id)
    clearDirectFundingAttempt(attempt.wallet, attempt.kind);
}
