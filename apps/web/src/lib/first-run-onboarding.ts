const VERSION = '1';
const STEP_COUNT = 5;

export interface OnboardingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function accountKey(address: string, suffix: string): string | null {
  const normalized = address.trim().toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(normalized)) return null;
  return `perpsx:first-run:${normalized}:${suffix}`;
}

export function hasCompletedFirstRun(address: string, storage: OnboardingStorage): boolean {
  const key = accountKey(address, 'complete');
  if (!key) return false;
  try { return storage.getItem(key) === VERSION; } catch { return false; }
}

export function readFirstRunStep(address: string, storage: OnboardingStorage): number {
  const key = accountKey(address, 'step');
  if (!key) return 0;
  try {
    const value = Number(storage.getItem(key));
    return Number.isInteger(value) ? Math.max(0, Math.min(STEP_COUNT - 1, value)) : 0;
  } catch { return 0; }
}

export function saveFirstRunStep(address: string, step: number, storage: OnboardingStorage): void {
  const key = accountKey(address, 'step');
  if (!key) return;
  try { storage.setItem(key, String(Math.max(0, Math.min(STEP_COUNT - 1, Math.trunc(step))))); } catch { /* Storage can be unavailable in private browsing. */ }
}

export function completeFirstRun(address: string, storage: OnboardingStorage): void {
  const completeKey = accountKey(address, 'complete');
  const stepKey = accountKey(address, 'step');
  if (!completeKey || !stepKey) return;
  try {
    storage.setItem(completeKey, VERSION);
    storage.removeItem(stepKey);
  } catch { /* Completion remains available in the current tab if storage is unavailable. */ }
}
