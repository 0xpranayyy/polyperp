import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerpsSession } from '@polymarket/client';

const status = vi.hoisted(() => ({ perpsFee: null as null | { builderAddress: string; feeRate: string; required: boolean }, perpsFeeRequired: true }));
vi.mock('@/lib/polymarket/builder-auth', () => ({
  fetchBuilderStatus: async () => ({ builderCredentialsConfigured: true, builderCode: null, perpsFee: status.perpsFee, perpsFeeRequired: status.perpsFeeRequired }),
}));

const { approvalCovers, approvedRate, builderFeeBlocksOrder, builderFeeOrderGate, connectPerpsSessionOnce, effectiveBuilderFeeRate, formatFeeRate, matchesConfiguredAttribution, openTaggedSession, refreshBuilderApproval, useBuilderFee } = await import('./builder-fee');
const { parsePerpsFee } = await vi.importActual<typeof import('./builder-auth')>('./builder-auth');

const B = '0x56687bf447db6ffa42ffe2204a05edaa20f55839';
const fee = { builderAddress: B, feeRate: '0.0002', required: false };
const fakeSession = { connect: vi.fn(async () => {}), close: vi.fn(async () => {}) } as unknown as PerpsSession;

describe('builder fee approval', () => {
  it('requires the resolved session fee to match the displayed fee', async () => {
    const terms = { builderAddress: B, feeRate: '0.0005' };
    expect(matchesConfiguredAttribution(terms, fee)).toBe(false);
    expect(matchesConfiguredAttribution({ ...terms, feeRate: '0.000200' }, fee)).toBe(true);
    status.perpsFee = fee;
    useBuilderFee.setState({ settings: fee, selfBuilderAccount: false });
    const session = {
      builderAttribution: terms,
      fetchBuilderApprovals: async () => [{ builder: B, maxFeeRate: '0.0005' }],
    } as unknown as PerpsSession;
    await refreshBuilderApproval(session);
    expect(useBuilderFee.getState()).toMatchObject({ approved: false, sessionTaggedBuilder: null });
    expect(builderFeeOrderGate(useBuilderFee.getState(), false)).toBe('approval-required');
  });

  it('uses the latest grant for this builder and treats revoked as zero', () => {
    expect(approvalCovers([], B, '0.0002')).toBe(false);
    expect(approvalCovers([{ builder: B.toUpperCase(), maxFeeRate: '0.0002', approvalVersion: 1 }], B, '0.0002')).toBe(true);
    expect(approvalCovers([{ builder: B, maxFeeRate: '0.0001', approvalVersion: 1 }], B, '0.0002')).toBe(false);
    expect(approvalCovers([
      { builder: B, maxFeeRate: '0.0005', approvalVersion: 1 },
      { builder: B, maxFeeRate: '0', approvalVersion: 2 },
    ], B, '0.0002')).toBe(false);
    expect(approvalCovers([{ builder: '0x' + '1'.repeat(40), maxFeeRate: '0.01', approvalVersion: 9 }], B, '0.0002')).toBe(false);
  });

  it('treats the saved approval as a maximum and permits a lower configured fee', () => {
    const higherApproval = [{ builder: B, maxFeeRate: '0.0005', approvalVersion: 1 }];
    expect(approvalCovers(higherApproval, B, '0.0002')).toBe(true);
    expect(approvalCovers(higherApproval, B, '0.0005')).toBe(true);
    expect(approvalCovers(higherApproval, B, '0.0006')).toBe(false);
    expect(approvedRate([{ builder: B, maxFeeRate: '0.0005', approvalVersion: 1 }], B)).toBe(0.0005);
    expect(approvedRate([{ builder: B, maxFeeRate: '0.0005', approvalVersion: 1 }, { builder: B, maxFeeRate: '0', approvalVersion: 2 }], B)).toBe(0);
    expect(approvedRate([], B)).toBe(0);
    expect(approvalCovers([{ builder: B, maxFeeRate: '0.0002' }], B, '0')).toBe(false);
  });

  it('estimates only the lower of the current fee and the approved maximum', () => {
    expect(effectiveBuilderFeeRate(fee, true, 0.0005)).toBe(0.0002);
    expect(effectiveBuilderFeeRate({ ...fee, feeRate: '0.0006' }, true, 0.0005)).toBe(0.0005);
    expect(effectiveBuilderFeeRate(fee, false, 0.0005)).toBe(0);
    expect(effectiveBuilderFeeRate(fee, null, null)).toBe(0);
  });

  it('formats rates as percentages', () => {
    expect(formatFeeRate('0.0002')).toBe('0.02%');
    expect(formatFeeRate('0.001')).toBe('0.1%');
    expect(formatFeeRate('0.000125')).toBe('0.0125%');
    expect(formatFeeRate('0.00000001')).toBe('0.000001%');
  });

  it('requires builder attribution and current fee consent for every order', () => {
    const req = { ...fee, required: true };
    expect(builderFeeBlocksOrder({ settings: req, approved: false }, false)).toBe(true);
    expect(builderFeeBlocksOrder({ settings: req, approved: false, sessionTaggedBuilder: B }, true)).toBe(true); // stale tag after revocation
    expect(builderFeeBlocksOrder({ settings: req, approved: false, sessionTaggedBuilder: null }, true)).toBe(true); // close cannot be untagged
    expect(builderFeeBlocksOrder({ settings: req, approved: null }, false)).toBe(true); // failed/unavailable check fails closed
    expect(builderFeeBlocksOrder({ settings: req, approved: true, sessionTaggedBuilder: B }, false)).toBe(false);
    expect(builderFeeBlocksOrder({ settings: fee, required: false, approved: false, sessionTaggedBuilder: B }, false)).toBe(true); // optional legacy mode still requires consent
    expect(builderFeeBlocksOrder({ settings: null, required: true, approved: null }, false)).toBe(true); // status unavailable fails closed
    expect(builderFeeBlocksOrder({ settings: null, required: true, approved: false }, true)).toBe(true); // no order without active attribution
    expect(builderFeeBlocksOrder({ settings: null, required: false, approved: false }, false)).toBe(true); // disabled fee never permits untagged risk
  });

  it('asks for approval only when the lookup confirms it is missing', () => {
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: false, sessionTaggedBuilder: B }, false)).toBe('approval-required');
    // The SDK has no resolved terms until the user approves. That first-use
    // state must open the approval UI, while still blocking the order.
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: false, sessionTaggedBuilder: null }, false)).toBe('approval-required');
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: null, sessionTaggedBuilder: B }, false)).toBe('approval-status-unavailable');
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: true, sessionTaggedBuilder: B }, false)).toBe('allow');
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: true, sessionTaggedBuilder: B }, true)).toBe('allow');
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: false, sessionTaggedBuilder: B }, true)).toBe('approval-required');
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: false }, true)).toBe('approval-required');
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: null, sessionTaggedBuilder: B }, true)).toBe('approval-status-unavailable');
    expect(builderFeeOrderGate({ settings: { ...fee, required: true }, approved: true, sessionTaggedBuilder: null }, false)).toBe('attribution-unavailable');
    expect(builderFeeOrderGate({ settings: null, required: true, approved: null, selfBuilderAccount: true }, false)).toBe('attribution-unavailable');
  });

  it('trusts only well-formed settings from the server', () => {
    expect(parsePerpsFee(null)).toBeNull();
    expect(parsePerpsFee({ builderAddress: 'nope', feeRate: '0.0002' })).toBeNull();
    expect(parsePerpsFee({ builderAddress: B, feeRate: '0.05' })).toBeNull();
    expect(parsePerpsFee({ builderAddress: B, feeRate: '0.0002', required: 'yes' })).toEqual({ builderAddress: B, feeRate: '0.0002', required: false });
  });
});

describe('openTaggedSession', () => {
  beforeEach(() => { status.perpsFee = null; useBuilderFee.setState({ settings: null, selfBuilderAccount: false, sessionTaggedBuilder: null, approved: null, promptOpen: false, dismissed: false }); });

  it('does not tag while the fee is off', async () => {
    const open = vi.fn(async (_: object) => fakeSession);
    await openTaggedSession(open, { credentials: 'c' });
    expect(open).toHaveBeenCalledWith({ credentials: 'c' });
  });

  it('tags with the builder address while the fee is on', async () => {
    status.perpsFee = fee;
    const taggedSession = { builderAttribution: { builderAddress: B, feeRate: fee.feeRate }, connect: vi.fn(async () => {}), close: vi.fn(async () => {}) } as unknown as PerpsSession;
    const open = vi.fn(async (_: object) => taggedSession);
    await openTaggedSession(open, { expiresIn: 1 });
    expect(open).toHaveBeenCalledWith({ expiresIn: 1, builderAttribution: B });
    expect(taggedSession.connect).toHaveBeenCalledTimes(1);
    expect(useBuilderFee.getState().sessionTaggedBuilder).toBe(B);
  });

  it('waits for SDK connection to resolve builder attribution before checking the tag', async () => {
    status.perpsFee = fee;
    const sessionShape: { builderAttribution?: { builderAddress: string; feeRate: string }; connect: () => Promise<void>; close: () => Promise<void> } = {
      builderAttribution: undefined as { builderAddress: string; feeRate: string } | undefined,
      connect: vi.fn(async () => { sessionShape.builderAttribution = { builderAddress: B, feeRate: fee.feeRate }; }),
      close: vi.fn(async () => {}),
    };
    const taggedSession = sessionShape as unknown as PerpsSession;
    await openTaggedSession(async () => taggedSession, { credentials: 'c' });
    expect(taggedSession.connect).toHaveBeenCalledTimes(1);
    expect(useBuilderFee.getState().sessionTaggedBuilder).toBe(B);
  });

  it('shares the connection promise with the trading event listener', async () => {
    const session = { connect: vi.fn(async () => {}) } as unknown as PerpsSession;
    await Promise.all([connectPerpsSessionOnce(session), connectPerpsSessionOnce(session)]);
    expect(session.connect).toHaveBeenCalledTimes(1);
  });

  it('does not mark the session tagged before the SDK resolves positive builder terms', async () => {
    status.perpsFee = fee;
    const open = vi.fn(async (_: object) => fakeSession);
    await openTaggedSession(open, { expiresIn: 1 });
    expect(useBuilderFee.getState().sessionTaggedBuilder).toBeNull();
  });

  it('opens the builder account without attribution or a trader approval prompt', async () => {
    status.perpsFee = fee;
    const open = vi.fn(async (_: object) => fakeSession);
    await openTaggedSession(open, { expiresIn: 1 }, B.toUpperCase());
    expect(open).toHaveBeenCalledWith({ expiresIn: 1 });
    expect(useBuilderFee.getState()).toMatchObject({ selfBuilderAccount: true, settings: null, promptOpen: false });
  });

  it('falls back to an untagged session on a builder error', async () => {
    status.perpsFee = fee;
    const open = vi.fn(async (r: object) => {
      if ('builderAttribution' in r) throw new Error('builder unavailable');
      return fakeSession;
    });
    await expect(openTaggedSession(open, { expiresIn: 1 })).resolves.toBe(fakeSession);
    expect(open).toHaveBeenLastCalledWith({ expiresIn: 1 });
  });

  it('keeps an untagged recovery session after the venue rejects attribution', async () => {
    status.perpsFee = { ...fee, required: true };
    const open = vi.fn(async (r: object) => {
      if ('builderAttribution' in r) throw new Error('builder unavailable');
      return fakeSession;
    });
    await expect(openTaggedSession(open, { expiresIn: 1 })).resolves.toBe(fakeSession);
    expect(open).toHaveBeenLastCalledWith({ expiresIn: 1 });
    expect(useBuilderFee.getState().sessionTaggedBuilder).toBeNull();
  });

  it('reuses an issued key if the builder handshake fails during connect', async () => {
    status.perpsFee = fee;
    const credentials = { proxy: B };
    const tagged = {
      ...fakeSession,
      credentials,
      connect: async () => { throw new Error('builder unavailable'); },
    } as unknown as PerpsSession;
    const open = vi.fn(async (r: object) => 'builderAttribution' in r ? tagged : fakeSession);
    await expect(openTaggedSession(open, { expiresIn: 1 })).resolves.toBe(fakeSession);
    expect(open).toHaveBeenLastCalledWith({ credentials });
    expect(useBuilderFee.getState().sessionTaggedBuilder).toBeNull();
  });

  it('never retries signing or unrelated errors (no second wallet prompt)', async () => {
    status.perpsFee = fee;
    const rejected = vi.fn(async () => { throw new Error('User rejected the builder request'); });
    await expect(openTaggedSession(rejected, {})).rejects.toThrow(/rejected/);
    expect(rejected).toHaveBeenCalledTimes(1);
    const limit = vi.fn(async () => { throw new Error('proxy_limit_reached'); });
    await expect(openTaggedSession(limit, {})).rejects.toThrow(/proxy_limit/);
    expect(limit).toHaveBeenCalledTimes(1);
  });

  it('records approval after a session opens and leaves it unknown if the check fails', async () => {
    status.perpsFee = fee;
    const ok = { fetchBuilderApprovals: async () => [{ builder: B, maxFeeRate: '0.0002', approvalVersion: 1 }] } as unknown as PerpsSession;
    await refreshBuilderApproval(ok);
    expect(useBuilderFee.getState()).toMatchObject({ approved: true, approvedRate: 0.0002, promptOpen: false });
    const older = { fetchBuilderApprovals: async () => [{ builder: B, maxFeeRate: '0.0005', approvalVersion: 1 }] } as unknown as PerpsSession;
    await refreshBuilderApproval(older);
    expect(useBuilderFee.getState()).toMatchObject({ approved: true, approvedRate: 0.0005, promptOpen: false });
    const missing = { fetchBuilderApprovals: async () => [] } as unknown as PerpsSession;
    await refreshBuilderApproval(missing);
    expect(useBuilderFee.getState()).toMatchObject({ approved: false, promptOpen: false });
    const broken = { fetchBuilderApprovals: async () => { throw new Error('down'); } } as unknown as PerpsSession;
    await refreshBuilderApproval(broken);
    expect(useBuilderFee.getState()).toMatchObject({ approved: null, approvedRate: null, promptOpen: false });
  });
});
