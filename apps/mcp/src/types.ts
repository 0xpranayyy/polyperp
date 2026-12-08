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
