import { beforeEach, expect, it, vi } from 'vitest';
import type { PerpsSession } from '@polymarket/client';
import { protectiveSession, checkSigningSession, recordTriggers } from './signing-session';
import { trackActivity } from '../activity-client';

const mock = vi.hoisted(() => ({
  current: vi.fn(), recover: vi.fn(),
  settings: { builderAddress: '0x'+'a'.repeat(40), feeRate: '0.0003', required: true },
}));
vi.mock('./session', () => ({ requireSession: mock.current, getActiveSession: mock.current, ensureBuilderAttributedSession: mock.recover }));
vi.mock('./builder-fee', async importOriginal => ({
  ...await importOriginal<typeof import('./builder-fee')>(), useBuilderFee: { getState: () => ({ settings: mock.settings }) },
}));
vi.mock('../activity-client', async importOriginal => ({
  ...await importOriginal<typeof import('../activity-client')>(), trackActivity: vi.fn(),
}));
const tagged = { credentials: {proxy:'one'}, builderAttribution: mock.settings } as unknown as PerpsSession;
const bare = {credentials: tagged.credentials};
beforeEach(() => { vi.resetAllMocks(); mock.current.mockReturnValue(tagged); });
it('checks the signing session itself and rejects stale references', async () => {
  expect(await protectiveSession()).toBe(tagged);
  expect(mock.recover).not.toHaveBeenCalled();
  checkSigningSession(tagged, mock.settings);
  mock.current.mockReturnValue(bare);
  expect(() => checkSigningSession(tagged, mock.settings)).toThrow();
  expect(() => checkSigningSession(bare as PerpsSession, mock.settings)).toThrow();
});
it('recovers same-proxy terms and rejects a wallet switch', async () => {
  mock.current.mockReturnValueOnce(bare);
  expect(await protectiveSession()).toBe(tagged);
  expect(mock.recover).toHaveBeenCalledOnce();
  mock.current.mockReturnValueOnce({credentials:{proxy:'two'}});
  await expect(protectiveSession()).rejects.toThrow('account changed');
});
it('preserves emergency protection on outage and records both child ids', async () => {
  mock.current.mockReturnValue(bare);
  mock.recover.mockRejectedValue(new Error('offline'));
  expect(await protectiveSession()).toBe(bare);
  recordTriggers('wallet',{takeProfit:{orderId:123},stopLoss:{orderId:456}},'BTC');
  expect(vi.mocked(trackActivity).mock.calls.map(c=>c[1].ref)).toEqual(['op:takeProfit:123:untagged','op:stopLoss:456:untagged']);
});
