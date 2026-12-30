'use client';

import type { PerpsCredentials } from '@polymarket/client';
import type { ApiKeyCreds } from '@polymarket/bindings/clob';

const LEGACY_STORAGE_KEY = 'polyperp:perps-credentials';
const ACCOUNT_KEY = 'polyperp:perps-account';
const DB_NAME = 'perpsx-secure-session';
const DB_VERSION = 1;
const ENVIRONMENT_ID = 'polymarket-perps-mainnet';
const KEY_ID = 'perps-credential-aes-gcm-v1';
const KEY_STORE = 'keys';
const CREDENTIAL_STORE = 'credentials';

type Stored = { wallet: string; credentials: PerpsCredentials };
type StoredEntry = { signer: string; accountWallet: string; credentials: PerpsCredentials };
type StoredV2 = { version: 2; entries: StoredEntry[] };
type StoredAccountEntry = { signer: string; wallet: string };
type StoredAccountsV2 = { version: 2; entries: StoredAccountEntry[] };
type CredentialRecord = {
  id: string;
  signer: string;
  accountWallet: string;
  iv: ArrayBuffer;
  ciphertext: ArrayBuffer;
  savedAt: number;
};
type KeyRecord = { id: string; key: CryptoKey };

/** A storage failure is deliberately different from a missing/expired key. */
export class SecureCredentialStorageError extends Error {
  constructor(message = 'Secure trading-session storage is unavailable in this browser. No new session was opened.') {
    super(message);
    this.name = 'SecureCredentialStorageError';
  }
}

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !('indexedDB' in window) || !globalThis.crypto?.subtle) {
    return Promise.reject(new SecureCredentialStorageError());
  }
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(KEY_STORE)) database.createObjectStore(KEY_STORE, { keyPath: 'id' });
      if (!database.objectStoreNames.contains(CREDENTIAL_STORE)) database.createObjectStore(CREDENTIAL_STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(new SecureCredentialStorageError());
    request.onblocked = () => reject(new SecureCredentialStorageError());
  }).catch((error: unknown) => {
    databasePromise = null;
    throw error instanceof SecureCredentialStorageError ? error : new SecureCredentialStorageError();
  });
  return databasePromise!;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new SecureCredentialStorageError());
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(new SecureCredentialStorageError());
    transaction.onabort = () => reject(new SecureCredentialStorageError());
  });
}

async function readKey(database: IDBDatabase): Promise<CryptoKey> {
  const read = database.transaction(KEY_STORE, 'readonly');
  const existing = await requestResult(read.objectStore(KEY_STORE).get(KEY_ID) as IDBRequest<KeyRecord | undefined>);
  await transactionDone(read);
  if (existing?.key) {
    if (existing.key.extractable) throw new SecureCredentialStorageError();
    return existing.key;
  }

  const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const write = database.transaction(KEY_STORE, 'readwrite');
  const store = write.objectStore(KEY_STORE);
  const currentRequest = store.get(KEY_ID) as IDBRequest<KeyRecord | undefined>;
  const key = await new Promise<CryptoKey>((resolve, reject) => {
    currentRequest.onsuccess = () => {
      const current = currentRequest.result;
      if (current?.key) resolve(current.key);
      else {
        store.put({ id: KEY_ID, key: generated } satisfies KeyRecord);
        resolve(generated);
      }
    };
    currentRequest.onerror = () => reject(new SecureCredentialStorageError());
  });
  await transactionDone(write);
  if (key.extractable) throw new SecureCredentialStorageError();
  return key;
}

function recordId(signer: string, accountWallet: string): string {
  return `${signer.toLowerCase()}:${accountWallet.toLowerCase()}`;
}

function clobRecordId(signer: string, accountWallet: string): string {
  return `clob:${recordId(signer, accountWallet)}`;
}

function additionalData(id: string): ArrayBuffer {
  const origin = typeof window === 'undefined' ? 'unknown-origin' : window.location?.origin ?? 'unknown-origin';
  const bytes = new TextEncoder().encode(`perpsx-session-v1:${ENVIRONMENT_ID}:${origin}:${id}`);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function encryptCredentials(signer: string, accountWallet: string, id: string, credentials: unknown): Promise<CredentialRecord> {
  const database = await openDatabase();
  const key = await readKey(database);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const serialized = new TextEncoder().encode(JSON.stringify(credentials));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additionalData(id) }, key, serialized);
  return {
    id,
    signer: signer.toLowerCase(),
    accountWallet: accountWallet.toLowerCase(),
    iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength),
    ciphertext,
    savedAt: Date.now(),
  };
}

async function decryptRecord<T>(record: CredentialRecord): Promise<T> {
  try {
    const database = await openDatabase();
    const key = await readKey(database);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: record.iv, additionalData: additionalData(record.id) }, key, record.ciphertext,
    );
    return JSON.parse(new TextDecoder().decode(plaintext)) as T;
  } catch {
    throw new SecureCredentialStorageError('Saved trading-session data could not be safely decrypted. Reconnect or clear this browser’s site data to recover.');
  }
}

function parseLegacyRecords(): StoredEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Stored | StoredV2;
    if ('version' in parsed && parsed.version === 2 && Array.isArray(parsed.entries)) return parsed.entries;
    if ('wallet' in parsed && typeof parsed.wallet === 'string' && parsed.credentials) {
      const wallet = parsed.wallet.toLowerCase();
      const accountForSigner = loadResolvedAccount(wallet);
      const signerForAccount = accountForSigner ? null : loadSignerForResolvedAccount(wallet);
      return [{
        signer: signerForAccount ?? wallet,
        accountWallet: accountForSigner ?? wallet,
        credentials: parsed.credentials,
      }];
    }
  } catch { /* corrupted legacy storage is not trusted */ }
  return [];
}

let migrationPromise: Promise<void> | null = null;
async function migrateLegacyCredentials(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (migrationPromise) return migrationPromise;
  migrationPromise = (async () => {
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(LEGACY_STORAGE_KEY); } catch { /* localStorage may be disabled */ }
    if (!raw) return;
    const entries = parseLegacyRecords();
    if (!entries.length) {
      try { window.localStorage.removeItem(LEGACY_STORAGE_KEY); } catch { /* best effort cleanup */ }
      return;
    }
    const database = await openDatabase();
    for (const entry of entries) await putCredential(database, entry.signer, entry.accountWallet, entry.credentials);
    // Remove the plaintext source only after every record has been encrypted and committed.
    try { window.localStorage.removeItem(LEGACY_STORAGE_KEY); } catch { throw new SecureCredentialStorageError(); }
  })().catch((error: unknown) => {
    migrationPromise = null;
    throw error instanceof SecureCredentialStorageError ? error : new SecureCredentialStorageError();
  });
  return migrationPromise;
}

async function putCredential(database: IDBDatabase, signer: string, accountWallet: string, credentials: PerpsCredentials): Promise<void> {
  const record = await encryptCredentials(signer, accountWallet, recordId(signer, accountWallet), credentials);
  const transaction = database.transaction(CREDENTIAL_STORE, 'readwrite');
  transaction.objectStore(CREDENTIAL_STORE).put(record);
  await transactionDone(transaction);
}

async function listCredentialRecords(): Promise<CredentialRecord[]> {
  await migrateLegacyCredentials();
  const database = await openDatabase();
  const transaction = database.transaction(CREDENTIAL_STORE, 'readonly');
  const records = await requestResult(transaction.objectStore(CREDENTIAL_STORE).getAll() as IDBRequest<CredentialRecord[]>);
  await transactionDone(transaction);
  return records;
}

/** Credentials are encrypted at rest and scoped to both signer and Perps account. */
export async function loadSessionCredentials(signer: string, accountWallet: string): Promise<PerpsCredentials | null> {
  const id = recordId(signer, accountWallet);
  const record = (await listCredentialRecords()).find((item) => item.id === id);
  return record ? decryptRecord<PerpsCredentials>(record) : null;
}

export async function saveSessionCredentials(signer: string, accountWallet: string, credentials: PerpsCredentials): Promise<void> {
  await migrateLegacyCredentials();
  const database = await openDatabase();
  await putCredential(database, signer, accountWallet, credentials);
}

/** Store the SDK's separate CLOB auth secret encrypted alongside the Perps session, scoped to signer + account. */
export async function loadClobApiCredentials(signer: string, accountWallet: string): Promise<ApiKeyCreds | null> {
  const id = clobRecordId(signer, accountWallet);
  const record = (await listCredentialRecords()).find((item) => item.id === id);
  return record ? decryptRecord<ApiKeyCreds>(record) : null;
}

export async function saveClobApiCredentials(signer: string, accountWallet: string, credentials: ApiKeyCreds): Promise<void> {
  await migrateLegacyCredentials();
  const database = await openDatabase();
  const record = await encryptCredentials(signer, accountWallet, clobRecordId(signer, accountWallet), credentials);
  const transaction = database.transaction(CREDENTIAL_STORE, 'readwrite');
  transaction.objectStore(CREDENTIAL_STORE).put(record);
  await transactionDone(transaction);
}

/** Clear only the SDK CLOB auth credential; preserve the user's Perps session key. */
export async function clearClobApiCredentials(signer: string, accountWallet: string): Promise<void> {
  await migrateLegacyCredentials();
  const database = await openDatabase();
  const transaction = database.transaction(CREDENTIAL_STORE, 'readwrite');
  transaction.objectStore(CREDENTIAL_STORE).delete(clobRecordId(signer, accountWallet));
  await transactionDone(transaction);
}

/** Prepare secure persistence before asking a wallet to authorize a new proxy. */
export async function prepareSecureCredentialStorage(): Promise<void> {
  await migrateLegacyCredentials();
  const database = await openDatabase();
  const key = await readKey(database);
  const id = `storage-probe:${ENVIRONMENT_ID}:${window.location?.origin ?? 'unknown-origin'}`;
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const payload = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additionalData(id) }, key, payload);
  const probe: CredentialRecord = {
    id, signer: '', accountWallet: '',
    iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength),
    ciphertext,
    savedAt: Date.now(),
  };
  const write = database.transaction(CREDENTIAL_STORE, 'readwrite');
  write.objectStore(CREDENTIAL_STORE).put(probe);
  await transactionDone(write);
  const cleanup = database.transaction(CREDENTIAL_STORE, 'readwrite');
  cleanup.objectStore(CREDENTIAL_STORE).delete(id);
  await transactionDone(cleanup);
}

export async function clearSessionCredentials(signer: string, accountWallet?: string): Promise<void> {
  await migrateLegacyCredentials();
  const database = await openDatabase();
  const transaction = database.transaction(CREDENTIAL_STORE, 'readwrite');
  const store = transaction.objectStore(CREDENTIAL_STORE);
  const records = await requestResult(store.getAll() as IDBRequest<CredentialRecord[]>);
  for (const record of records) {
    if (record.id === recordId(signer, record.accountWallet)
      && record.signer === signer.toLowerCase()
      && (!accountWallet || record.accountWallet === accountWallet.toLowerCase())) store.delete(record.id);
  }
  await transactionDone(transaction);
}

/** Clear both encrypted credential types on explicit logout or account switch. */
export async function clearAccountCredentials(signer: string, accountWallet?: string): Promise<void> {
  await clearSessionCredentials(signer, accountWallet);
  await migrateLegacyCredentials();
  const database = await openDatabase();
  const transaction = database.transaction(CREDENTIAL_STORE, 'readwrite');
  const store = transaction.objectStore(CREDENTIAL_STORE);
  const records = await requestResult(store.getAll() as IDBRequest<CredentialRecord[]>);
  for (const record of records) {
    if (record.id === clobRecordId(signer, record.accountWallet)
      && record.signer === signer.toLowerCase()
      && (!accountWallet || record.accountWallet === accountWallet.toLowerCase())) store.delete(record.id);
  }
  await transactionDone(transaction);
}

export async function loadStoredCredentials(wallet: string): Promise<PerpsCredentials | null> {
  const matches = (await listCredentialRecords()).filter((item) => item.id === recordId(item.signer, item.accountWallet)
    && (item.accountWallet === wallet.toLowerCase() || item.signer === wallet.toLowerCase()));
  if (matches.length !== 1) return null;
  const credentials = await decryptRecord<PerpsCredentials>(matches[0]!);
  return credentials.expiresAt > Date.now() ? credentials : null;
}

/** Never guess between several Perps accounts controlled by the same signer. */
export async function loadCredentialsForSigner(signer: string): Promise<{ accountWallet: string; credentials: PerpsCredentials } | null> {
  const normalizedSigner = signer.toLowerCase();
  const records = (await listCredentialRecords()).filter((item) => item.signer === normalizedSigner && item.id === recordId(item.signer, item.accountWallet));
  const mappedWallet = loadResolvedAccount(normalizedSigner);
  if (mappedWallet) {
    const mapped = records.find((item) => item.accountWallet === mappedWallet.toLowerCase());
    if (mapped) return { accountWallet: mapped.accountWallet, credentials: await decryptRecord<PerpsCredentials>(mapped) };
    // localStorage is only a pointer to the encrypted IndexedDB record. If it
    // is stale and exactly one credential remains for this signer, recover the
    // account from that credential instead of treating it as absent and
    // registering another proxy. With multiple records, keep the ambiguity
    // closed and require an explicit account choice.
    if (records.length !== 1) return null;
    const only = records[0]!;
    saveResolvedAccount(normalizedSigner, only.accountWallet);
    return { accountWallet: only.accountWallet, credentials: await decryptRecord<PerpsCredentials>(only) };
  }
  if (records.length !== 1) return null;
  const record = records[0]!;
  return { accountWallet: record.accountWallet, credentials: await decryptRecord<PerpsCredentials>(record) };
}

export async function saveStoredCredentials(wallet: string, credentials: PerpsCredentials): Promise<void> {
  await saveSessionCredentials(wallet, wallet, credentials);
}

export async function clearStoredCredentials(): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction([KEY_STORE, CREDENTIAL_STORE], 'readwrite');
  transaction.objectStore(KEY_STORE).clear();
  transaction.objectStore(CREDENTIAL_STORE).clear();
  await transactionDone(transaction);
  try { window.localStorage.removeItem(LEGACY_STORAGE_KEY); } catch { /* best effort */ }
  migrationPromise = null;
}

/** Remember which Perps account this signer last used. This is public identity data, not a credential. */
export function saveResolvedAccount(signer: string, accountWallet: string): void {
  if (typeof window === 'undefined') return;
  try {
    const normalizedSigner = signer.toLowerCase();
    let entries: StoredAccountEntry[] = [];
    try {
      const raw = window.localStorage.getItem(ACCOUNT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredAccountEntry | StoredAccountsV2;
        if ('version' in parsed && parsed.version === 2 && Array.isArray(parsed.entries)) entries = parsed.entries;
        else if ('signer' in parsed && typeof parsed.signer === 'string' && typeof parsed.wallet === 'string') entries = [parsed];
      }
    } catch { /* start a fresh mapping if old local data is malformed */ }
    window.localStorage.setItem(ACCOUNT_KEY, JSON.stringify({
      version: 2,
      entries: [
        { signer: normalizedSigner, wallet: accountWallet.toLowerCase() },
        ...entries.filter((entry) => entry.signer.toLowerCase() !== normalizedSigner),
      ].slice(0, 10),
    } satisfies StoredAccountsV2));
    window.dispatchEvent(new CustomEvent('perpsx:account', { detail: { signer: normalizedSigner, account: accountWallet.toLowerCase() } }));
  } catch { /* mapping is a convenience; credentials remain account-scoped */ }
}

export function loadResolvedAccount(signer: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAccountEntry | StoredAccountsV2;
    if ('version' in parsed && parsed.version === 2 && Array.isArray(parsed.entries)) {
      return parsed.entries.find((entry) => entry.signer.toLowerCase() === signer.toLowerCase())?.wallet ?? null;
    }
    if ('signer' in parsed && parsed.signer?.toLowerCase() === signer.toLowerCase()) return parsed.wallet ?? null;
    return null;
  } catch { return null; }
}

function loadSignerForResolvedAccount(accountWallet: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAccountEntry | StoredAccountsV2;
    const entries = 'version' in parsed && parsed.version === 2 && Array.isArray(parsed.entries)
      ? parsed.entries
      : 'signer' in parsed && typeof parsed.signer === 'string' && typeof parsed.wallet === 'string'
        ? [parsed]
        : [];
    const matches = entries.filter((entry) => entry.wallet.toLowerCase() === accountWallet.toLowerCase());
    return matches.length === 1 ? matches[0]!.signer.toLowerCase() : null;
  } catch { return null; }
}

export function clearResolvedAccount(): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.removeItem(ACCOUNT_KEY); } catch { /* best effort */ }
}
