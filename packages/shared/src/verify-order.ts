import { verifyTypedData } from 'viem';
import type { SignedOrderPayload } from './types';
import { EIP712_DOMAIN, ORDER_TYPES, orderPayloadToTypedData, getEip712Domain } from './eip712';

const MAX_ORDER_AGE_MS = 5 * 60 * 1000;

export function validateSignedOrderPayload(payload: SignedOrderPayload): void {
  if (!payload.walletAddress?.startsWith('0x')) throw new Error('Invalid wallet address');
  if (!payload.marketId) throw new Error('Missing marketId');
  if (!payload.size || Number(payload.size) <= 0) throw new Error('Invalid size');
  if (Date.now() - payload.timestamp > MAX_ORDER_AGE_MS) throw new Error('Order signature expired');
  if (payload.timestamp > Date.now() + 60_000) throw new Error('Order timestamp in future');
}

export async function verifyOrderSignature(
  payload: SignedOrderPayload,
  signature: `0x${string}`,
  expectedWallet?: string,
  vaultAddress?: `0x${string}`,
): Promise<void> {
  validateSignedOrderPayload(payload);

  if (expectedWallet && payload.walletAddress.toLowerCase() !== expectedWallet.toLowerCase()) {
    throw new Error('Order wallet does not match account');
  }

  const domain = vaultAddress ? getEip712Domain(vaultAddress) : EIP712_DOMAIN;
  const valid = await verifyTypedData({
    address: payload.walletAddress as `0x${string}`,
    domain,
    types: ORDER_TYPES,
    primaryType: 'Order',
    message: orderPayloadToTypedData(payload),
    signature,
  });

  if (!valid) throw new Error('Invalid order signature');
}
