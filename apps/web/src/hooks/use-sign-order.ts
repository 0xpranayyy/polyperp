'use client';

import { useSignTypedData, useAccount } from 'wagmi';
import type { PlaceOrderRequest, SignedOrderPayload } from '@polyperp/shared';
import { getEip712Domain, DEFAULT_VAULT_ADDRESS, ORDER_TYPES, orderPayloadToTypedData } from '@polyperp/shared';

export function useSignOrder() {
  const { signTypedDataAsync } = useSignTypedData();
  const { address } = useAccount();

  const signOrder = async (order: PlaceOrderRequest, price: number): Promise<{ signature: string; signedOrder: SignedOrderPayload }> => {
    if (!address) throw new Error('Wallet not connected');

    const signedOrder: SignedOrderPayload = {
      marketId: order.marketId,
      side: order.side,
      type: order.type,
      price: price.toString(),
      size: order.size.toString(),
      leverage: order.leverage,
      marginMode: order.marginMode,
      timeInForce: order.timeInForce ?? 'GTC',
      postOnly: order.postOnly ?? false,
      reduceOnly: order.reduceOnly ?? false,
      timestamp: Date.now(),
      walletAddress: address,
    };

    const vault = (process.env.NEXT_PUBLIC_VAULT_ADDRESS as `0x${string}` | undefined) ?? DEFAULT_VAULT_ADDRESS;
    const domain = getEip712Domain(vault);

    const signature = await signTypedDataAsync({
      domain,
      types: ORDER_TYPES,
      primaryType: 'Order',
      message: orderPayloadToTypedData(signedOrder),
    });

    return { signature, signedOrder };
  };

  return { signOrder, address };
}
