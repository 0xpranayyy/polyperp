import { SqliteStore } from './sqlite';
import type { PersistedStore } from './sqlite';

export type { PersistedStore };

export class Persistence {
  private sqlite = new SqliteStore();
  private cache: PersistedStore;
  private dirty = false;

  constructor() {
    this.sqlite.seedMarketsIfEmpty();
    this.cache = this.sqlite.toStore();
    this.cache.ledger = [];
    this.cache.fundingPayments = [];
    this.cache.liquidations = [];
    this.cache.settlements = [];
  }

  get data(): PersistedStore { return this.cache; }
  get db(): SqliteStore { return this.sqlite; }

  nextSequence(): number {
    const seq = this.sqlite.nextSequence();
    this.cache.sequence = seq;
    return seq;
  }

  markDirty(): void { this.dirty = true; }

  flush(): void {
    if (!this.dirty) return;
    for (const m of this.cache.markets) this.sqlite.saveMarket(m);
    for (const w of this.cache.wallets) this.sqlite.saveWallet(w);
    for (const o of this.cache.orders) this.sqlite.saveOrder(o);
    for (const p of this.cache.positions) this.sqlite.savePosition(p);
    for (const t of this.cache.trades.slice(-100)) this.sqlite.saveTrade(t);
    for (const f of this.cache.fills.slice(-200)) this.sqlite.saveFill(f);
    for (const l of this.cache.ledger.slice(-50)) this.sqlite.saveLedger(l);
    this.sqlite.saveRestingOrders(this.cache.restingOrders);
    this.sqlite.setInsuranceFund(this.cache.insuranceFund);
    for (const [marketId, candles] of Object.entries(this.cache.candles)) {
      const last = candles[candles.length - 1];
      if (last) this.sqlite.saveCandle(marketId, last);
    }
    this.dirty = false;
  }
}
