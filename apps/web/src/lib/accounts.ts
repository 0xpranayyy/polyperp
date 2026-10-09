'use client';

export type AccountRole = 'trader' | 'viewer';

export type AccountProfile = {
  address: string;
  label: string;
  role: AccountRole;
  lastUsedAt: string;
};

const STORAGE_KEY = 'perpsx:accounts';

export function listAccounts(): AccountProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AccountProfile[]) : [];
  } catch {
    return [];
  }
}

function save(all: AccountProfile[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all.slice(0, 20)));
}

export function upsertAccount(address: string, patch: Partial<Pick<AccountProfile, 'label' | 'role'>> = {}) {
  if (typeof window === 'undefined') return;
  const addr = address.toLowerCase();
  const all = listAccounts();
  const i = all.findIndex((a) => a.address === addr);
  const next: AccountProfile = {
    address: addr,
    label: patch.label ?? all[i]?.label ?? `${addr.slice(0, 6)}…${addr.slice(-4)}`,
    role: patch.role ?? all[i]?.role ?? 'trader',
    lastUsedAt: new Date().toISOString(),
  };
  if (i >= 0) all[i] = next;
  else all.unshift(next);
  save(all.sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt)));
  return next;
}

const shortAddress = (addr: string) => `${addr.slice(0, 6)}…${addr.slice(-4)}`;

/** The display name a user chose for this address, or null if they never set one. */
export function getAccountLabel(address?: string | null): string | null {
  if (!address) return null;
  const addr = address.toLowerCase();
  const label = listAccounts().find((a) => a.address === addr)?.label?.trim();
  return label && label !== shortAddress(addr) ? label : null;
}

/** Display name for an address: the saved label, else the short address. */
export function displayNameFor(address: string): string {
  return getAccountLabel(address) ?? `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function getAccountRole(address?: string | null): AccountRole {
  if (!address) return 'trader';
  return listAccounts().find((a) => a.address === address.toLowerCase())?.role ?? 'trader';
}

export function setAccountRole(address: string, role: AccountRole) {
  return upsertAccount(address, { role });
}

export function setAccountLabel(address: string, label: string) {
  return upsertAccount(address, { label });
}

export function removeAccount(address: string) {
  save(listAccounts().filter((a) => a.address !== address.toLowerCase()));
}
