export function accountScopeKey(accountId: string | null | undefined): string | null {
  return accountId ? accountId.toLowerCase() : null;
}

export function isAccountScopeChange(current: string | null | undefined, next: string | null | undefined): boolean {
  return accountScopeKey(current) !== accountScopeKey(next);
}
