import type { PlaceOrderRequest } from '@polyperp/shared';
import type { MarginMode, OrderType, TimeInForce } from '@polyperp/shared';

/** What a `place_order` preview shows, and what its token is bound to. */
export type OrderPreview = {
  market: string;
  marketId: string;
  side: 'buy' | 'sell';
  type: OrderType;
  timeInForce: TimeInForce;
  marginMode: MarginMode;
  leverage: number;
  postOnly: boolean;
  reduceOnly: boolean;
  /** Size after the venue's quantity quantization — what would actually trade. */
  size: number;
  /** The price the preview was built against, and where it came from. */
  referencePrice: number;
  referencePriceSource: 'limit_price' | 'best_quote' | 'mark_price';
  limitPrice: number | null;
  notionalUsd: number;
  initialMarginUsd: number;
  estimatedLiquidationPrice: number | null;
  liquidationPriceBasis: string;
  existingPositionLiquidationPrice: number | null;
  estimatedFeeUsd: number | null;
  feeRate: number | null;
  feeEstimateUnavailableReason: string | null;
  /** PerpsX builder fee charged on top of the venue fee; 0 when not attributed. */
  builderFeeRate: number;
  builderFeeUsd: number;
  /** The builder this order is attributed to, or null when it is not attributed. */
  attributedBuilder: string | null;
  walletAvailableUsd: number;
  openNotionalUsdBefore: number;
  openNotionalUsdAfter: number;
  takeProfitPrice: number | null;
  stopLossPrice: number | null;
  maxSlippagePct: number | null;
};

/**
 * What a preview token stands for: the numbers shown AND the exact order they
 * were built from, so a confirm that carries only the token submits precisely
 * what was previewed rather than re-deriving it from arguments.
 */
export interface PendingOrder {
  preview: OrderPreview;
  order: PlaceOrderRequest;
  /** Which tool issued it, so a token cannot be redeemed through the other one. */
  tool: 'place_order' | 'close_position';
}
