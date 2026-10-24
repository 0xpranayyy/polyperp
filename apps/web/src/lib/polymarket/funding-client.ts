'use client';

import { remoteBuilderSigning, type SecureClient } from '@polymarket/client';
import { signerFrom } from '@polymarket/client/viem';
import type { WalletClient } from 'viem';
import { createSiweMessage } from 'viem/siwe';

/**
 * Funding-only Polymarket client (Deposit Wallet creation, approvals, deposits,
 * transfers), separate from the trading client.
 *
 * It carries `remoteBuilderSigning`: every relayer request is signed by
 * /api/funding/sign, which holds the Builder secret and only signs requests
 * for the signed-in user's own wallet. This is what lets PerpsX create a
 * Polymarket Deposit Wallet for a new user and fund it gaslessly, the way
 * polymarket.com does.
 *
 * It must stay separate from the trading client: an `apiKey` on the client
 * that opens the Perps session is applied to the WebSocket handshake too, and
 * browsers cannot send those headers on a WebSocket upgrade.
 */

let statusCache: boolean | null = null;
let activeWithdrawalGrant: string | null = null;

export function setFundingWithdrawalGrant(grant: string | null) { activeWithdrawalGrant = grant; }

/** Whether the server can create and fund Deposit Wallets (Builder credentials configured). */
export async function walletSetupAvailable(): Promise<boolean> {
  if (statusCache != null) return statusCache;
  try {
    const res = await fetch('/api/funding/status', { cache: 'no-store' });
    statusCache = res.ok && !!(await res.json()).walletSetupEnabled;
  } catch {
    statusCache = false;
  }
  return statusCache;
}

export class FundingSignInError extends Error {}

/**
 * Make sure there is a funding session for this signer, asking for one SIWE
 * signature if not. The session is an HttpOnly cookie valid for 12 hours.
 */
export async function ensureFundingSession(walletClient: WalletClient): Promise<void> {
  const address = walletClient.account?.address;
  if (!address) throw new FundingSignInError('Wallet address unavailable');
  const current = await fetch('/api/funding/session', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (current?.address && current.address.toLowerCase() === address.toLowerCase()) return;

  const nonceRes = await fetch('/api/funding/nonce', { cache: 'no-store', credentials: 'same-origin' });
  if (!nonceRes.ok) throw new FundingSignInError('Wallet setup is not available right now');
  const { nonce } = await nonceRes.json();
  const message = createSiweMessage({
    domain: window.location.host,
    address,
    statement: 'Sign in to PerpsX to set up and fund your Polymarket wallet. This does not move funds or cost gas.',
    uri: window.location.origin,
    version: '1',
    chainId: 137,
    nonce,
    issuedAt: new Date(),
  });
  const signature = await walletClient.signMessage({ account: walletClient.account!, message });
  const res = await fetch('/api/funding/session', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message, signature }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new FundingSignInError(`Sign-in for wallet setup failed (${err.error ?? res.status})`);
  }
}

const clients = new Map<string, Promise<SecureClient>>();

/**
 * The funding client for this signer, optionally bound to a specific
 * Polymarket wallet. Without `wallet`, the SDK resolves the signer's Deposit
 * Wallet and, because this client has builder authorization, creates it if it
 * does not exist yet (docs: perps/fund-your-account, "New Programmatic Wallet").
 */
export function getFundingClient(walletClient: WalletClient, wallet?: string): Promise<SecureClient> {
  const signer = walletClient.account?.address?.toLowerCase();
  if (!signer) return Promise.reject(new Error('Wallet address unavailable'));
  const key = `${signer}:${wallet?.toLowerCase() ?? 'deposit-wallet'}`;
  let p = clients.get(key);
  if (!p) {
    p = (async () => {
      const { createSecureClient } = await import('@polymarket/client');
      return createSecureClient({
        signer: signerFrom(walletClient),
        apiKey: remoteBuilderSigning({
          url: '/api/funding/sign', credentials: 'same-origin',
          headers: () => {
            const headers: Record<string, string> = {};
            if (activeWithdrawalGrant) headers['x-perpsx-withdrawal-grant'] = activeWithdrawalGrant;
            return headers;
          },
        }),
        ...(wallet ? { wallet } : {}),
      });
    })();
    // A failed creation must not be cached: the next attempt retries.
    p.catch(() => clients.delete(key));
    clients.set(key, p);
  }
  return p;
}

export function clearFundingClients() {
  clients.clear();
}
