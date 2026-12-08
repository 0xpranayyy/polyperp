import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { parseBuilderFeeSettings, checkAgainstVenue, readBuilderFee, resetBuilderStatusCache, MAX_FEE_RATE } = await import('./builder-fee');

const ADDR = '0x56687bf447db6ffa42ffe2204a05edaa20f55839';
const on = { PERPS_BUILDER_FEE_ENABLED: 'true', PERPS_BUILDER_ADDRESS: ADDR, PERPS_BUILDER_FEE_RATE: '0.0002' };
const venue = (body: object, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('builder fee settings', () => {
  it('is off unless explicitly switched on', () => {
    expect(parseBuilderFeeSettings({})).toBe('switched_off');
    expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_FEE_ENABLED: 'false' })).toBe('switched_off');
    expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_FEE_ENABLED: '' })).toBe('switched_off');
  });

  it('needs a real builder address', () => {
    expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_ADDRESS: '' })).toBe('bad_address');
    expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_ADDRESS: '0x' + '0'.repeat(40) })).toBe('bad_address');
    expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_ADDRESS: '0x' + 'ab'.repeat(32) })).toBe('bad_address'); // the bytes32 builder code is not it
  });

  it('refuses typos and anything above the 0.1% guard', () => {
    for (const rate of ['', '0', '-0.0001', '1e-4', '2%', '0.02', '0.0011', 'abc', '.']) {
      expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_FEE_RATE: rate }), rate).toBe('bad_rate');
    }
    expect(MAX_FEE_RATE).toBe(0.001);
    expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_FEE_RATE: '0.001' })).toMatchObject({ feeRate: '0.001' });
  });

  it('parses a valid configuration; attribution and fee consent are mandatory', () => {
    expect(parseBuilderFeeSettings(on)).toEqual({ builderAddress: ADDR, feeRate: '0.0002', required: true });
    expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_FEE_REQUIRED: 'false' }))
      .toEqual({ builderAddress: ADDR, feeRate: '0.0002', required: true });
    expect(parseBuilderFeeSettings({ ...on, PERPS_BUILDER_ADDRESS: ADDR.toUpperCase().replace('0X', '0x'), PERPS_BUILDER_FEE_REQUIRED: 'yes' }))
      .toEqual({ builderAddress: ADDR, feeRate: '0.0002', required: true });
  });

  it('stays off unless Polymarket has the builder registered, enabled and under its cap', () => {
    const s = { builderAddress: ADDR, feeRate: '0.0002', required: false };
    expect(checkAgainstVenue(s, null)).toBe('status_unavailable');
    expect(checkAgainstVenue(s, { registered: false, enabled: true, admissionEnabled: true, maxFeeRate: 0.001 })).toBe('not_registered');
    expect(checkAgainstVenue(s, { registered: true, enabled: false, admissionEnabled: true, maxFeeRate: 0.001 })).toBe('builder_disabled');
    expect(checkAgainstVenue(s, { registered: true, enabled: true, admissionEnabled: false, maxFeeRate: 0.001 })).toBe('admission_disabled');
    expect(checkAgainstVenue(s, { registered: true, enabled: true, admissionEnabled: true, maxFeeRate: 0.0001 })).toBe('above_cap');
    expect(checkAgainstVenue(s, { registered: true, enabled: true, admissionEnabled: true, maxFeeRate: 0.0002 })).toBeNull();
  });
});

describe('readBuilderFee', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); resetBuilderStatusCache(); });
  const stubOn = () => { for (const [k, v] of Object.entries(on)) vi.stubEnv(k, v); };

  it('is off by default without asking Polymarket', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await readBuilderFee()).toEqual({ active: null, off: 'switched_off', required: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is active when switched on and Polymarket accepts the builder', async () => {
    stubOn();
    vi.stubGlobal('fetch', venue({ address: ADDR, registered: true, enabled: true, admission_enabled: true, max_fee_rate: '0.0005' }));
    expect(await readBuilderFee()).toEqual({ active: { builderAddress: ADDR, feeRate: '0.0002', required: true }, off: null, required: true });
  });

  it('keeps fees off when admission is disabled or the status omits that field', async () => {
    stubOn();
    vi.stubGlobal('fetch', venue({ address: ADDR, registered: true, enabled: true, admission_enabled: false, max_fee_rate: '0.0005' }));
    expect((await readBuilderFee(10)).off).toBe('admission_disabled');
    resetBuilderStatusCache();
    vi.stubGlobal('fetch', venue({ address: ADDR, registered: true, enabled: true, max_fee_rate: '0.0005' }));
    expect((await readBuilderFee(11)).off).toBe('status_unavailable');
  });

  it('turns off when the pause switch is on', async () => {
    stubOn();
    vi.stubEnv('PERPS_BUILDER_FEE_REQUIRED', 'true');
    vi.stubEnv('OPS_PAUSE_BUILDER_FEE', 'true');
    vi.stubGlobal('fetch', venue({ registered: true, enabled: true, max_fee_rate: '0.0005' }));
    expect(await readBuilderFee()).toEqual({ active: null, off: 'paused', required: true });
  });

  it('turns off when Polymarket cannot be reached or answers with an error', async () => {
    stubOn();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect((await readBuilderFee(1)).off).toBe('status_unavailable');
    resetBuilderStatusCache();
    vi.stubGlobal('fetch', venue({ status: 'err', error: 'invalid address' }, 400));
    expect((await readBuilderFee(2)).off).toBe('status_unavailable');
  });
});
