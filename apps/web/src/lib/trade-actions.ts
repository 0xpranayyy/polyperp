export type TradeBottomPanel = 'orders' | 'positions' | 'fills';

export type TradeActions = {
  submit?: () => void;
  cancelConfirm?: () => void;
  setSide?: (side: 'buy' | 'sell') => void;
  setOrderType?: (type: 'market' | 'limit') => void;
  applySizePct?: (pct: number) => void;
  cancelAll?: () => void;
  switchBottomPanel?: (panel: TradeBottomPanel) => void;
  isConfirmOpen?: () => boolean;
  isInputFocused?: () => boolean;
};

let actions: TradeActions = {};

export function registerTradeActions(patch: TradeActions) {
  actions = { ...actions, ...patch };
}

export function unregisterTradeActions(keys: (keyof TradeActions)[]) {
  const next = { ...actions };
  for (const k of keys) delete next[k];
  actions = next;
}

export function getTradeActions() {
  return actions;
}
