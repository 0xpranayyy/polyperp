import { createHmac, randomBytes } from 'crypto';

export function generateApiCredentials(): { apiKey: string; apiSecret: string; passphrase: string } {
  return {
    apiKey: randomBytes(16).toString('hex'),
    apiSecret: randomBytes(32).toString('hex'),
    passphrase: randomBytes(12).toString('hex'),
  };
}

export function signRequest(
  secret: string,
  timestamp: string,
  method: string,
  path: string,
  body: string,
): string {
  const message = `${timestamp}${method.toUpperCase()}${path}${body}`;
  return createHmac('sha256', secret).update(message).digest('base64');
}

export function verifyRequest(
  secret: string,
  timestamp: string,
  method: string,
  path: string,
  body: string,
  signature: string,
): boolean {
  const expected = signRequest(secret, timestamp, method, path, body);
  return expected === signature;
}
