/**
 * Everything the tools share. One instance per process.
 */
import { OrderStateStore } from './order-state.js';
import { PreviewStore } from './preview.js';
import { Venue } from './venue.js';
import type { PendingOrder } from './types.js';

export type ServerContext = {
  venue: Venue;
  orders: OrderStateStore;
  previews: PreviewStore<PendingOrder>;
};

export function createContext(): ServerContext {
  return {
    venue: new Venue(),
    orders: new OrderStateStore(),
    previews: new PreviewStore<PendingOrder>(),
  };
}
