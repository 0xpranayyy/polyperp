import type { Db } from '../rewards/db';

export type AttemptState = 'reserved' | 'submitted' | 'confirmed' | 'failed' | 'cancelled';
type Attempt = {
  id: string;
  wallet: string;
  kind: 'deposit' | 'withdraw' | 'handoff';
  amountBase: string;
  intent: string;
  state: AttemptState;
  reference?: string;
};

export function parseAttempt(raw: unknown): Attempt | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Partial<Attempt>;
  if (
    Object.keys(a).some(
      (k) => !['id', 'kind', 'intent', 'reference', 'state', 'wallet', 'amountBase', 'startedAt'].includes(k),
    )
  )
    return null;
  if (
    typeof a.id !== 'string' ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(a.id) ||
    typeof a.wallet !== 'string' ||
    !/^0x[\da-f]{40}$/i.test(a.wallet) ||
    !['deposit', 'withdraw', 'handoff'].includes(String(a.kind)) ||
    typeof a.kind !== 'string' ||
    typeof a.amountBase !== 'string' ||
    !/^[1-9]\d{0,37}$/.test(a.amountBase) ||
    typeof a.intent !== 'string' ||
    !/^[\w:-]{1,160}$/.test(a.intent) ||
    !a.state ||
    typeof a.state !== 'string' ||
    !['reserved', 'submitted', 'confirmed', 'failed', 'cancelled'].includes(a.state)
  )
    return null;
  if (a.state === 'reserved' || a.state === 'cancelled') {
    if (a.reference != null) return null;
  } else if (
    typeof a.reference !== 'string' ||
    !(a.kind !== 'withdraw' ? /^0x[\da-f]{64}$/i : /^[\w:-]{1,160}$/).test(a.reference)
  )
    return null;
  return { ...a, wallet: a.wallet.toLowerCase(), intent: a.intent.toLowerCase() } as Attempt;
}

// Browser reports are recovery evidence only. Never use these rows to
// credit balances, sign transfers, infer volume, or calculate revenue.
export async function recordAttempt(db: Db, owner: string, a: Attempt) {
  const params = [owner, a.id, a.wallet, a.kind, a.amountBase, a.intent];
  const rows =
    a.state === 'reserved'
      ? await db.query(
          `insert into funding_attempts(owner_user_id,attempt_id,wallet,kind,amount_base,intent,state)
        values ($1,$2,$3,$4,$5,$6,'reserved') on conflict do nothing returning attempt_id`,
          params,
        )
      : await db.query(
          `update funding_attempts set state=$7, reference=$8, updated_at=now()
        where owner_user_id=$1 and attempt_id=$2 and wallet=$3 and kind=$4 and amount_base=$5 and intent=$6
          and (state='reserved' or (state='submitted' and reference=$8 and $7 <> 'cancelled')
            or (state=$7 and reference=$8 and state in ('confirmed','failed')))
        returning attempt_id`,
          [...params, a.state, a.reference ?? null],
        );
  return rows.length === 1;
}
