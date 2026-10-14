import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { edgeConfigEndpoint, envOpsFlags, mergeOpsFlags, readOpsFlags } = await import('./ops');

describe('ops flags', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('is open by default', async () => {
    expect(await readOpsFlags()).toEqual({ tradingPaused: false, walletSetupPaused: false, builderFeePaused: false, notice: null });
  });

  it('accepts common truthy spellings only', () => {
    vi.stubEnv('OPS_PAUSE_TRADING', 'TRUE');
    vi.stubEnv('OPS_PAUSE_WALLET_SETUP', '0');
    expect(envOpsFlags()).toMatchObject({ tradingPaused: true, walletSetupPaused: false });
  });

  it('trims and caps the notice', () => {
    vi.stubEnv('OPS_NOTICE', `  ${'x'.repeat(400)}  `);
    expect(envOpsFlags().notice).toHaveLength(280);
  });

  it('pauses if either source pauses; the Edge Config notice wins', () => {
    const env = { tradingPaused: false, walletSetupPaused: true, builderFeePaused: false, notice: 'env' };
    expect(mergeOpsFlags(env, { opsPauseTrading: true, opsPauseBuilderFee: 'on', opsNotice: 'edge' }))
      .toEqual({ tradingPaused: true, walletSetupPaused: true, builderFeePaused: true, notice: 'edge' });
    expect(mergeOpsFlags(env, {})).toEqual(env);
  });

  it('reads Edge Config items from the connection string', async () => {
    expect(edgeConfigEndpoint('https://edge-config.vercel.com/ecfg_abc?token=t1')).toBe('https://edge-config.vercel.com/ecfg_abc/items?token=t1');
    expect(edgeConfigEndpoint('not a url')).toBeNull();
    vi.stubEnv('EDGE_CONFIG', 'https://edge-config.vercel.com/ecfg_abc?token=t1');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ opsPauseTrading: 'true' }))));
    expect((await readOpsFlags(1)).tradingPaused).toBe(true);
  });
});
