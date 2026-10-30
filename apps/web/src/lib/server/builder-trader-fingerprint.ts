import { createHmac } from 'node:crypto';

const ADDRESS = /^0x[0-9a-f]{40}$/i;

/** Stable, keyed identifier shared by the receipt worker and local tests. Never store the input address. */
export function builderTraderFingerprint(address: string, secret: string): string {
  if (!ADDRESS.test(address) || secret.length < 32) throw new Error('Invalid builder trader fingerprint input.');
  return createHmac('sha256', secret).update(address.toLowerCase()).digest('hex');
}
