export interface WarningStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Claim one client warning per position for this browser tab session.
 * The in-memory set prevents overlapping effects; session storage also
 * survives refreshes so an already-seen warning does not pop up again.
 */
export function claimLiquidationWarning(
  warned: Set<string>,
  key: string,
  storage?: WarningStorage,
): boolean {
  if (warned.has(key)) return false;
  warned.add(key);

  try {
    if (storage?.getItem(key)) return false;
    storage?.setItem(key, '1');
  } catch {
    // Browser storage can be unavailable in private/restricted contexts.
    // The in-memory guard still prevents repeated warnings until unmount.
  }

  return true;
}

export function liquidationWarningKey(accountId: string, positionId: string): string {
  return `perpsx:liquidation-warning:v1:${accountId}:${positionId}`;
}
