import type { SignedOrderPayload } from './types';

const DEFAULT_CHAIN_ID = 137;
export const DEFAULT_VAULT_ADDRESS = '0x0000000000000000000000000000000000000001' as const;

export function getEip712Domain(verifyingContract: `0x${string}`, chainId = DEFAULT_CHAIN_ID) {
  return {
    name: 'PerpsX',
    version: '2',
    chainId,
    verifyingContract,
  } as const;
}

export const EIP712_DOMAIN = getEip712Domain(DEFAULT_VAULT_ADDRESS);
export const AUTH_DOMAIN = getEip712Domain('0x0000000000000000000000000000000000000000');

export const AUTH_TYPES = {
  Auth: [
    { name: 'message', type: 'string' },
    { name: 'nonce', type: 'string' },
    { name: 'timestamp', type: 'uint256' },
  ],
} as const;

export const ORDER_TYPES = {
  Order: [
    { name: 'marketId', type: 'string' },
    { name: 'side', type: 'string' },
    { name: 'type', type: 'string' },
    { name: 'price', type: 'string' },
    { name: 'size', type: 'string' },
    { name: 'leverage', type: 'uint256' },
    { name: 'marginMode', type: 'string' },
    { name: 'timeInForce', type: 'string' },
    { name: 'postOnly', type: 'bool' },
    { name: 'reduceOnly', type: 'bool' },
    { name: 'timestamp', type: 'uint256' },
    { name: 'walletAddress', type: 'address' },
  ],
} as const;

export function buildAuthMessage(nonce: string): string {
  return `Sign in to PerpsX\n\nNonce: ${nonce}\n\nThis request will not trigger a blockchain transaction or cost any gas fees.`;
}

export function orderPayloadToTypedData(payload: SignedOrderPayload) {
  return {
    marketId: payload.marketId,
    side: payload.side,
    type: payload.type,
    price: payload.price,
    size: payload.size,
    leverage: BigInt(payload.leverage),
    marginMode: payload.marginMode,
    timeInForce: payload.timeInForce,
    postOnly: payload.postOnly,
    reduceOnly: payload.reduceOnly,
    timestamp: BigInt(payload.timestamp),
    walletAddress: payload.walletAddress as `0x${string}`,
  };
}

export function roundToTick(price: number, tickSize: number): number {
  if (tickSize <= 0) return price;
  return Math.round(price / tickSize) * tickSize;
}
