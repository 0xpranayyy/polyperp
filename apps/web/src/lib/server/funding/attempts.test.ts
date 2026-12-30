import { PUSD_ADDRESS } from '../../bridge/assets';
import { observeTransfers } from './reconcile';
import { it, expect } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import { parseAttempt, recordAttempt } from './attempts';

const owner = crypto.randomUUID();
const attempt = {
  id: crypto.randomUUID(),
  wallet: '0x' + 'a'.repeat(40),
  amountBase: '12500000',
  kind: 'deposit',
  intent: 'bridge:receipt',
  state: 'reserved',
} as const;
it('rejects invalid amounts, references, injected fields and invalid operation identifiers', () => {
  for (const patch of [
    { amountBase: '1e9' },
    { wallet: '0x' },
    { state: 'submitted' },
    { id: 'bad' },
    { state: 'cancelled', reference: 'x' },
  ]) {
    expect(parseAttempt({ ...attempt, ...patch })).toBeNull();
  }
});
it('reserves once across devices, binds references, rejects replay, and isolates owners', async () => {
  const db = await createTestDb();
  await db.query('insert into beta_users (id,privy_subject) values ($1,$2)', [owner, 'test-owner']);
  const second = { ...attempt, id: crypto.randomUUID() };
  expect(await Promise.all([recordAttempt(db, owner, attempt), recordAttempt(db, owner, second)])).toEqual([
    true,
    false,
  ]);
  const submitted = { ...attempt, state: 'submitted', reference: '0x' + 'a'.repeat(64) } as const;
  expect(await recordAttempt(db, owner, submitted)).toBe(true);
  expect(await recordAttempt(db, owner, { ...attempt, state: 'cancelled' })).toBe(false);
  expect(
    await recordAttempt(db, owner, { ...submitted, state: 'confirmed', reference: '0x' + 'b'.repeat(64) }),
  ).toBe(false);
  expect(await recordAttempt(db, crypto.randomUUID(), { ...submitted, state: 'confirmed' })).toBe(false);
  expect(await recordAttempt(db, owner, { ...submitted, state: 'confirmed' })).toBe(true);
  expect(await recordAttempt(db, owner, second)).toBe(false);
  expect(await recordAttempt(db, owner, { ...second, intent: 'different' })).toBe(true);
  const handoff = { ...attempt, id: crypto.randomUUID(), kind: 'handoff', intent: 'withdrawal-42' } as const;
  expect(await recordAttempt(db, owner, handoff)).toBe(true);
  expect(await recordAttempt(db, owner, { ...handoff, state: 'cancelled' })).toBe(true);
  const next = { ...handoff, id: crypto.randomUUID() };
  expect(await recordAttempt(db, owner, next)).toBe(true);
  expect(await recordAttempt(db, owner, { ...next, state: 'submitted', reference: submitted.reference })).toBe(
    true,
  );
  expect(await recordAttempt(db, owner, { ...next, id: crypto.randomUUID() })).toBe(false);
  const op = {
    kind: 'withdraw',
    bridgeAddress: attempt.wallet,
    destination: { chainId: '1', address: attempt.wallet },
    createdAt: Date.now(),
  };
  await db.query(
    `insert into funding_operations(owner_user_id,operation_id,polymarket_wallet,kind,lifecycle_status,reconciliation_status,operation,client_updated_at)
    values ($1,'w',$2,'withdraw','bridging','browser_reported',$3::jsonb,1)`,
    [owner, attempt.wallet, JSON.stringify(op)],
  );
  const read = async () => ({
    transactions: [
      {
        fromChainId: '137',
        fromTokenAddress: PUSD_ADDRESS,
        fromAmountBaseUnit: '10000000',
        toChainId: '1',
        toTokenAddress: attempt.wallet,
        status: 'COMPLETED' as const,
        txHash: submitted.reference,
        createdTimeMs: Date.now(),
      },
    ],
    nextCursor: null,
  });
  expect(await observeTransfers(db, read)).toEqual({ checked: 1, observed: 1, errors: 0 });
  expect((await observeTransfers(db, read)).checked).toBe(0);
  expect((await db.query('select lifecycle_status,bridge_observation from funding_operations'))[0]).toMatchObject({
    lifecycle_status: 'bridging',
    bridge_observation: { status: 'COMPLETED' },
  });
}, 20000);
