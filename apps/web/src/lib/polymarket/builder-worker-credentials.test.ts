import { describe, expect, it } from 'vitest';
import { projectBuilderWorkerCredentials } from './builder-worker-credentials';

const address = `0x${'a'.repeat(40)}`;
const credentials = { proxy: `0x${'b'.repeat(40)}`, secret: 'opaque-secret', privateKey: 'never-export-this', expiresAt: 2_000 };

describe('builder worker credential projection', () => {
  it('exports only proxy and secret for the exact configured account', () => {
    const result = projectBuilderWorkerCredentials({ credentials, expectedAccount: address, resolvedAccount: address, now: 1_000 });
    expect(result).toEqual({ proxy: credentials.proxy, secret: credentials.secret, expiresAt: 2_000, account: address });
    expect(result).not.toHaveProperty('privateKey');
  });

  it('rejects credentials resolved for another account', () => {
    expect(() => projectBuilderWorkerCredentials({ credentials, expectedAccount: address, resolvedAccount: `0x${'c'.repeat(40)}`, now: 1_000 }))
      .toThrow(/registered builder account/);
  });

  it('rejects expired credentials', () => {
    expect(() => projectBuilderWorkerCredentials({ credentials, expectedAccount: address, resolvedAccount: address, now: 2_000 }))
      .toThrow(/expired/);
  });
});
