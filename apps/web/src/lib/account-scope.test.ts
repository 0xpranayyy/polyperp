import { describe, expect, it } from 'vitest';
import { accountScopeKey, isAccountScopeChange } from './account-scope';

describe('account-scoped activity', () => {
  it('normalizes wallet identities for account-scoped cache keys', () => {
    expect(accountScopeKey('0xAbC')).toBe('0xabc');
    expect(accountScopeKey(null)).toBeNull();
  });

  it('detects wallet changes without treating address casing as a new account', () => {
    expect(isAccountScopeChange('0xAbC', '0xabc')).toBe(false);
    expect(isAccountScopeChange('0xabc', '0xdef')).toBe(true);
    expect(isAccountScopeChange(null, '0xabc')).toBe(true);
  });
});
