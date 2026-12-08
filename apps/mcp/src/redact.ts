/**
 * Credential scrubbing.
 *
 * The audit log, stderr diagnostics and every error message a tool returns run
 * through this. Two layers: generic shapes that look like secrets, and the
 * exact secret values this process holds, registered at load time. The second
 * layer matters because an SDK error can quote a request body back at us.
 */

const EXACT_SECRETS = new Set<string>();

/** Register a literal secret value so it can never appear in output. */
export function registerSecret(value: string | undefined | null): void {
  if (typeof value === 'string' && value.length >= 8) EXACT_SECRETS.add(value);
}

export function clearRegisteredSecrets(): void {
  EXACT_SECRETS.clear();
}

/** 0x-prefixed 32-byte hex: a private key. Never a tx hash in our payloads. */
const PRIVATE_KEY_RE = /\b(?:0x)?[0-9a-fA-F]{64}\b/g;
/**
 * `"secret":"…"`, `secret=…`, `passphrase: …` and friends. The second group
 * swallows the key's own closing quote in JSON, which is why it is not simply
 * `[:=]`.
 */
const LABELLED_SECRET_RE =
  /\b(privateKey|private_key|secret|passphrase|apiSecret|api_secret|authorization|cookie)\b("?\s*[:=]\s*)("?)([^",\s}]{4,})\3/gi;

export function redact(input: unknown): string {
  let text = typeof input === 'string' ? input : safeStringify(input);
  for (const secret of EXACT_SECRETS) {
    if (secret && text.includes(secret)) text = text.split(secret).join('[redacted]');
  }
  text = text.replace(LABELLED_SECRET_RE, (_m, key: string, sep: string, quote: string) => `${key}${sep}${quote}[redacted]${quote}`);
  text = text.replace(PRIVATE_KEY_RE, '[redacted]');
  return text;
}

/** Deep-redact a JSON-shaped value, keeping it JSON-shaped. */
export function redactValue<T>(value: T): unknown {
  return JSON.parse(redact(safeStringify(value)));
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, replaceBigInt) ?? String(value);
  } catch {
    return String(value);
  }
}

function replaceBigInt(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? value.toString() : value;
}

/** `0x1234…abcd` — for logging an address without the full value. */
export function maskAddress(address: string | undefined | null): string {
  if (!address) return 'unknown';
  const a = String(address);
  return a.length <= 12 ? a : `${a.slice(0, 6)}…${a.slice(-4)}`;
}
