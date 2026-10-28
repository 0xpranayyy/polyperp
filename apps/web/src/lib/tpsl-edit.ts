import type { Order, Position } from '@polyperp/shared';

export function isEditablePositionTpSl(order: Order): boolean {
  return order.status === 'open' && order.reduceOnly && order.tpsl?.scope === 'position';
}

export function validatePositionTpSlEdit(
  order: Order,
  position: Position | undefined,
  triggerPrice: number,
  tickSize: number,
): string | null {
  if (!isEditablePositionTpSl(order) || !order.tpsl) return 'This protective order cannot be edited safely.';
  if (!position || position.marketId !== order.marketId || position.size <= 0) return 'The matching open position could not be confirmed.';
  if (!Number.isFinite(triggerPrice) || triggerPrice <= 0) return 'Enter a valid trigger price.';
  if (!Number.isFinite(tickSize) || tickSize <= 0) return 'Market price increment is unavailable.';
  const ticks = triggerPrice / tickSize;
  if (Math.abs(ticks - Math.round(ticks)) > 1e-8) return `Price must follow the ${tickSize} tick size.`;

  const isTp = order.tpsl.kind === 'tp';
  const validSide = position.side === 'long'
    ? (isTp ? triggerPrice > position.markPrice : triggerPrice < position.markPrice)
    : (isTp ? triggerPrice < position.markPrice : triggerPrice > position.markPrice);
  return validSide ? null : `For this ${position.side} position, the ${order.tpsl.kind.toUpperCase()} trigger must be ${position.side === 'long' ? (isTp ? 'above' : 'below') : (isTp ? 'below' : 'above')} the current mark.`;
}

export function isSameProtectiveOrder(current: Order | undefined, expected: Order): boolean {
  return Boolean(current
    && current.id === expected.id
    && current.status === expected.status
    && current.updatedAt === expected.updatedAt
    && current.tpsl?.kind === expected.tpsl?.kind
    && current.tpsl?.scope === expected.tpsl?.scope
    && current.tpsl?.triggerPrice === expected.tpsl?.triggerPrice);
}
