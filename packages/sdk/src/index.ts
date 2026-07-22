import type { Market, PlaceOrderRequest, Position, Wallet, OrderBook } from '@polyperp/shared';

export class PerpMarketClient {
  constructor(
    private baseUrl: string,
    private userId?: string,
  ) {}

  setUserId(userId: string) {
    this.userId = userId;
  }

  private async request<T>(path: string, opts: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(opts.headers as Record<string, string>),
    };
    if (this.userId) headers['x-user-id'] = this.userId;

    const res = await fetch(`${this.baseUrl}${path}`, { ...opts, headers });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async login(email: string) {
    const data = await this.request<{ user: { id: string }; token: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    this.userId = data.token;
    return data;
  }

  getMarkets() {
    return this.request<Market[]>('/markets');
  }

  getOrderBook(marketId: string) {
    return this.request<OrderBook>(`/markets/${marketId}/orderbook`);
  }

  placeOrder(order: PlaceOrderRequest) {
    return this.request('/orders', { method: 'POST', body: JSON.stringify(order) });
  }

  getPositions() {
    return this.request<Position[]>('/positions');
  }

  getBalance() {
    return this.request<Wallet>('/account/balance');
  }

  streamOrderbook(marketSymbol: string, wsUrl: string, onData: (book: OrderBook) => void) {
    const ws = new WebSocket(wsUrl);
    ws.onopen = () => {
      ws.send(JSON.stringify({ channel: 'orderbook', market: marketSymbol }));
    };
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.channel === 'orderbook') onData(msg.data);
    };
    return () => ws.close();
  }
}

export { PerpMarketClient as default };
