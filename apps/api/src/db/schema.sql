CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  display_name TEXT,
  bio TEXT,
  avatar_url TEXT,
  wallet_address TEXT NOT NULL,
  proxy_wallet_address TEXT NOT NULL,
  kyc_tier INTEGER DEFAULT 0,
  region TEXT DEFAULT 'US',
  onboarding_complete INTEGER DEFAULT 0,
  api_key TEXT,
  api_secret TEXT,
  settings_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wallets (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  balance_pusd REAL NOT NULL DEFAULT 0,
  available_balance REAL NOT NULL DEFAULT 0,
  margin_used REAL NOT NULL DEFAULT 0,
  isolated_margin REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS markets (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  asset_class TEXT NOT NULL,
  max_leverage INTEGER NOT NULL,
  maintenance_margin_pct REAL NOT NULL,
  initial_margin_pct REAL NOT NULL,
  tick_size REAL NOT NULL,
  min_order_size REAL NOT NULL,
  taker_delay_ms INTEGER DEFAULT 0,
  index_price REAL NOT NULL,
  mark_price REAL NOT NULL,
  perp_price REAL NOT NULL,
  funding_rate REAL NOT NULL,
  next_funding_time TEXT NOT NULL,
  change_24h REAL DEFAULT 0,
  volume_24h REAL DEFAULT 0,
  open_interest REAL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  market_id TEXT NOT NULL REFERENCES markets(id),
  side TEXT NOT NULL,
  type TEXT NOT NULL,
  price REAL NOT NULL,
  size REAL NOT NULL,
  filled_size REAL DEFAULT 0,
  leverage INTEGER NOT NULL,
  margin_mode TEXT NOT NULL,
  time_in_force TEXT DEFAULT 'GTC',
  post_only INTEGER DEFAULT 0,
  reduce_only INTEGER DEFAULT 0,
  status TEXT NOT NULL,
  signature TEXT,
  sequence INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_market ON orders(market_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS trades (
  id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL,
  buy_order_id TEXT NOT NULL,
  sell_order_id TEXT NOT NULL,
  buy_user_id TEXT NOT NULL,
  sell_user_id TEXT NOT NULL,
  price REAL NOT NULL,
  size REAL NOT NULL,
  sequence INTEGER NOT NULL,
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trades_market ON trades(market_id);

CREATE TABLE IF NOT EXISTS fills (
  id TEXT PRIMARY KEY,
  trade_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  market_id TEXT NOT NULL,
  side TEXT NOT NULL,
  price REAL NOT NULL,
  size REAL NOT NULL,
  fee REAL NOT NULL,
  is_maker INTEGER NOT NULL,
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fills_user ON fills(user_id);

CREATE TABLE IF NOT EXISTS positions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  market_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  size REAL NOT NULL,
  entry_price REAL NOT NULL,
  mark_price REAL NOT NULL,
  leverage INTEGER NOT NULL,
  margin_mode TEXT NOT NULL,
  margin REAL NOT NULL,
  liquidation_price REAL DEFAULT 0,
  unrealized_pnl REAL DEFAULT 0,
  realized_pnl REAL DEFAULT 0,
  funding_paid REAL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_positions_user ON positions(user_id);

CREATE TABLE IF NOT EXISTS ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  ref_id TEXT,
  description TEXT NOT NULL,
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id);

CREATE TABLE IF NOT EXISTS resting_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  market_id TEXT NOT NULL,
  side TEXT NOT NULL,
  price REAL NOT NULL,
  remaining REAL NOT NULL,
  timestamp INTEGER NOT NULL,
  sequence INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_resting_market ON resting_orders(market_id);

CREATE TABLE IF NOT EXISTS candles (
  market_id TEXT NOT NULL,
  time INTEGER NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume REAL NOT NULL,
  PRIMARY KEY (market_id, time)
);

CREATE TABLE IF NOT EXISTS settlements (
  id TEXT PRIMARY KEY,
  trade_id TEXT NOT NULL,
  status TEXT NOT NULL,
  tx_hash TEXT,
  created_at TEXT NOT NULL,
  confirmed_at TEXT
);

CREATE TABLE IF NOT EXISTS funding_payments (
  id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL,
  position_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  rate REAL NOT NULL,
  amount REAL NOT NULL,
  timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS liquidations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  position_id TEXT NOT NULL,
  market_id TEXT NOT NULL,
  type TEXT NOT NULL,
  size REAL NOT NULL,
  price REAL NOT NULL,
  pnl REAL NOT NULL,
  penalty REAL NOT NULL,
  timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS algo_bots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  market_id TEXT NOT NULL,
  config_json TEXT NOT NULL,
  status TEXT DEFAULT 'paused',
  pnl REAL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_algo_user ON algo_bots(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token);

CREATE TABLE IF NOT EXISTS auth_nonces (
  address TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_deposits (
  tx_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  created_at TEXT NOT NULL
);
