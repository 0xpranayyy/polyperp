export interface BuilderWorkerCredentials {
  proxy: string;
  secret: string;
  expiresAt: number;
  account: string;
}

/** Project the SDK session down to the two values the receipt collector needs. */
export function projectBuilderWorkerCredentials(input: {
  credentials: { proxy: string; secret: string; expiresAt: number };
  expectedAccount: string;
  resolvedAccount: string;
  now?: number;
}): BuilderWorkerCredentials {
  const expected = input.expectedAccount.toLowerCase();
  const account = input.resolvedAccount.toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(expected) || account !== expected) {
    throw new Error('Connected signer did not resolve to the registered builder account.');
  }
  if (!/^0x[a-f0-9]{40}$/i.test(input.credentials.proxy) || !input.credentials.secret.trim()) {
    throw new Error('Polymarket returned incomplete builder worker credentials.');
  }
  if (!Number.isFinite(input.credentials.expiresAt) || input.credentials.expiresAt <= (input.now ?? Date.now())) {
    throw new Error('Polymarket returned expired builder worker credentials.');
  }
  return {
    proxy: input.credentials.proxy,
    secret: input.credentials.secret,
    expiresAt: input.credentials.expiresAt,
    account,
  };
}
