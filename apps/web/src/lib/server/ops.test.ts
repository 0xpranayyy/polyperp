import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { readOpsFlags } = await import('./ops');

describe('ops flags', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('is open by default', () => {
    expect(readOpsFlags()).toEqual({ tradingPaused: false, walletSetupPaused: false, notice: null });
  });

  it('accepts common truthy spellings only', () => {
    vi.stubEnv('OPS_PAUSE_TRADING', 'TRUE');
    vi.stubEnv('OPS_PAUSE_WALLET_SETUP', '0');
    expect(readOpsFlags()).toMatchObject({ tradingPaused: true, walletSetupPaused: false });
  });

  it('trims and caps the notice', () => {
    vi.stubEnv('OPS_NOTICE', `  ${'x'.repeat(400)}  `);
    expect(readOpsFlags().notice).toHaveLength(280);
  });
});
