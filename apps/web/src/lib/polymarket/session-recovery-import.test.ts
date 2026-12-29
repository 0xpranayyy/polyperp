import { describe, expect, it } from 'vitest';
import { parseSessionRecoveryImport } from './session-recovery-import';

const address = '0x3b72D01897B202624d90b0594e74254AFe3e96Ed';
const proxy = '0xec0f4f47a2539f82450310ee3f8314afd179d2ca';

describe('parseSessionRecoveryImport', () => {
  it('normalizes the address and expiry and ignores secret or unknown fields', () => {
    const parsed = parseSessionRecoveryImport(JSON.stringify({ address, keys: [{ proxy, expiry: 1_798_543_917_452, label: 'polyperp-web', secret: 'ignored' }] }), 1_700_000_000_000);
    expect(parsed.accountWallet).toBe(address.toLowerCase());
    expect(parsed.sessions).toEqual([{ proxy, label: 'polyperp-web', expiresAt: 1_798_543_917_452, expired: false, perpsx: true, agent: false }]);
    expect(JSON.stringify(parsed)).not.toContain('secret');
  });

  it('keeps unlabeled sessions unknown and converts second-based expiries', () => {
    const parsed = parseSessionRecoveryImport(JSON.stringify({ address, keys: [{ proxy, expiry: 1_700_000_001 }] }), 1_700_000_000_000);
    expect(parsed.sessions[0]).toMatchObject({ label: null, perpsx: false, expiresAt: 1_700_000_001_000 });
  });

  it('rejects a mismatched or malformed list', () => {
    expect(() => parseSessionRecoveryImport('{')).toThrow(/valid JSON/);
    expect(() => parseSessionRecoveryImport(JSON.stringify({ address: '0x123', keys: [{ proxy, expiry: 1 }] }))).toThrow(/valid account address/);
    expect(() => parseSessionRecoveryImport(JSON.stringify({ address, keys: [] }))).toThrow(/session entries/);
  });
});
