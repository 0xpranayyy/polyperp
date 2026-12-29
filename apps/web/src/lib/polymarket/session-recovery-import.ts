import { SESSION_LABEL, type TradingSessionKey } from './session-keys';

export type ImportedTradingSession = Pick<TradingSessionKey, 'proxy' | 'label' | 'expiresAt' | 'expired' | 'perpsx' | 'agent'>;
export type ImportedTradingSessions = { accountWallet: string; sessions: ImportedTradingSession[] };

const ADDRESS = /^0x[\da-f]{40}$/i;
const MAX_IMPORT_CHARS = 1_000_000;
const MAX_SESSIONS = 256;

/** Parse a user-provided Polymarket proxy list locally; unknown credential fields are ignored. */
export function parseSessionRecoveryImport(text: string, now = Date.now()): ImportedTradingSessions {
  if (text.length > MAX_IMPORT_CHARS) throw new Error('This session list is too large to import.');
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { throw new Error('That file is not valid JSON. Choose the Polymarket session-list response and try again.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The session list must be a JSON object.');
  const record = value as Record<string, unknown>;
  const accountWallet = typeof record.address === 'string' ? record.address.toLowerCase() : '';
  if (!ADDRESS.test(accountWallet)) throw new Error('The file does not contain a valid account address.');
  if (!Array.isArray(record.keys) || record.keys.length === 0 || record.keys.length > MAX_SESSIONS) {
    throw new Error(`The file must contain between 1 and ${MAX_SESSIONS} session entries.`);
  }
  const seen = new Set<string>();
  const sessions: ImportedTradingSession[] = [];
  for (const item of record.keys) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const key = item as Record<string, unknown>;
    if (typeof key.proxy !== 'string' || !ADDRESS.test(key.proxy)) continue;
    const proxy = key.proxy.toLowerCase();
    if (seen.has(proxy)) continue;
    const rawExpiry = Number(key.expiry ?? key.expiresAt);
    if (!Number.isFinite(rawExpiry) || rawExpiry <= 0) continue;
    const expiresAt = rawExpiry < 1_000_000_000_000 ? rawExpiry * 1000 : rawExpiry;
    const label = typeof key.label === 'string' && key.label.length <= 80 ? key.label : null;
    seen.add(proxy);
    sessions.push({ proxy, label, expiresAt, expired: expiresAt <= now, perpsx: label === SESSION_LABEL, agent: false });
  }
  if (!sessions.length) throw new Error('No usable session addresses were found in that file.');
  return { accountWallet, sessions };
}
