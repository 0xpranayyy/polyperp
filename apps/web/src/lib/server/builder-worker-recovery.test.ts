import { describe, expect, it, vi } from 'vitest';
import { BuilderApiError, verificationRetryDelay, verifyBuilderWithRecovery } from './builder-worker-recovery';

describe('builder worker verification recovery', () => {
  it('paces rejected credentials without requiring a host restart and succeeds only after verification', async () => {
    const verify = vi.fn().mockRejectedValueOnce(new BuilderApiError(401)).mockResolvedValue(undefined);
    const wait = vi.fn().mockResolvedValue(undefined);
    const failed = vi.fn().mockResolvedValue(undefined);
    expect(await verifyBuilderWithRecovery({ verify, wait, failed, stopped: () => false })).toBe(true);
    expect(wait).toHaveBeenCalledWith(300_000);
    expect(verify).toHaveBeenCalledTimes(2);
    expect(failed).toHaveBeenCalledWith(expect.any(BuilderApiError), 300_000);
  });

  it('stops cleanly during an authentication retry without verifying again', async () => {
    let stopped = false;
    const verify = vi.fn().mockRejectedValue(new BuilderApiError(401));
    const result = await verifyBuilderWithRecovery({ verify, stopped: () => stopped,
      wait: async () => { stopped = true; }, failed: async () => {} });
    expect(result).toBe(false);
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('does not ingest or retry account mismatches', async () => {
    const error = new Error('The Perps credentials do not match PERPS_BUILDER_ADDRESS');
    const wait = vi.fn();
    await expect(verifyBuilderWithRecovery({ verify: async () => { throw error; }, wait,
      stopped: () => false, failed: async () => {} })).rejects.toBe(error);
    expect(wait).not.toHaveBeenCalled();
  });

  it('retries transient failures but not unsupported requests', () => {
    expect(verificationRetryDelay(new BuilderApiError(403))).toBe(300_000);
    expect(verificationRetryDelay(new BuilderApiError(429))).toBe(60_000);
    expect(verificationRetryDelay(new BuilderApiError(503))).toBe(60_000);
    expect(verificationRetryDelay(new TypeError('fetch failed'))).toBe(60_000);
    expect(verificationRetryDelay(new BuilderApiError(400))).toBeNull();
  });
});
