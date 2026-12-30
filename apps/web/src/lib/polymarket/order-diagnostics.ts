import type { PlaceOrderRequest } from '@polyperp/shared';

/** An order acknowledgement is evidence of tagging, while receipts establish earnings. */
export function acknowledgedBuilderMatches(
  builder: { address: string; feeRate: string } | undefined,
  expected: { builderAddress: string; feeRate: string },
): boolean {
  return !!builder && builder.address.toLowerCase() === expected.builderAddress.toLowerCase()
    && Number(builder.feeRate) === Number(expected.feeRate) && Number(expected.feeRate) > 0;
}

/** Keep only bounded, non-secret venue identifiers and numeric trading context. */
export function orderRejectionDiagnostic(input: {
  order: PlaceOrderRequest;
  instrumentId?: number;
  collateral?: number;
  requiredMargin?: number;
  platformFee?: number;
  builderRate?: number;
  approved?: boolean | null;
  clientOrderId?: string | null;
  error: unknown;
  submitted: boolean;
}) {
  const error = input.error as { code?: unknown; message?: unknown; status?: unknown } | null;
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,63}$/i.test(error.code)
    ? error.code : null;
  // Arbitrary provider messages can contain credentials or signatures.
  const message = typeof error?.message === 'string' && /^[a-z][a-z0-9_]{0,63}$/i.test(error.message)
    ? error.message : null;
  const numeric = (n: number | undefined) => n != null && Number.isFinite(n) ? n : null;
  return {
    marketId: input.order.marketId, instrumentId: numeric(input.instrumentId),
    type: input.order.type, side: input.order.side, quantity: numeric(input.order.size),
    price: numeric(input.order.price), leverage: numeric(input.order.leverage),
    collateral: numeric(input.collateral), requiredMargin: numeric(input.requiredMargin),
    platformFee: numeric(input.platformFee), builderRate: numeric(input.builderRate),
    approved: input.approved ?? null, clientOrderId: input.clientOrderId ?? null,
    submitted: input.submitted, venueCode: code, venueMessage: message,
    status: typeof error?.status === 'number' ? error.status : null,
  };
}
