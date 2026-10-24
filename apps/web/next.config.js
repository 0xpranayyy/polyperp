const path = require('path');

/**
 * Baseline security headers. The CSP here only restricts framing, plugins and
 * <base>, which cannot break wallet or market integrations; a full script/connect
 * allow-list should follow once production traffic shows every origin in use.
 */
const rpcOrigin = (() => {
  try { return new URL(process.env.NEXT_PUBLIC_POLYGON_RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || '').origin; } catch { return ''; }
})();

/**
 * Full allow-list, sent as Report-Only: browsers log violations to the console
 * but block nothing. Watch production consoles, add any missing origin, then
 * move it into the enforced Content-Security-Policy. Next.js inline scripts
 * need 'unsafe-inline' until nonces are added.
 */
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''} https://auth.privy.io https://va.vercel-scripts.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  [
    "connect-src 'self'",
    'https://api.perpetuals.polymarket.com wss://ws.perpetuals.polymarket.com',
    'https://bridge.polymarket.com https://relayer-v2.polymarket.com https://*.polymarket.com',
    'https://auth.privy.io https://*.privy.io wss://*.privy.io https://*.privy.systems',
    'https://*.walletconnect.com wss://*.walletconnect.com https://*.walletconnect.org wss://*.walletconnect.org https://*.web3modal.org https://*.reown.com',
    'https://*.drpc.org https://polygon-rpc.com https://*.coinbase.com',
    'https://*.ingest.sentry.io https://*.ingest.de.sentry.io https://vitals.vercel-insights.com',
    rpcOrigin,
  ].filter(Boolean).join(' '),
  'frame-src https://auth.privy.io https://*.privy.io https://verify.walletconnect.com https://verify.walletconnect.org https://*.coinbase.com https://*.moonpay.com',
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');

const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy-Report-Only', value: CSP_REPORT_ONLY },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'microphone=(), geolocation=(), browsing-topics=()' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Monorepo: trace files from workspace root (hoisted next / shared package)
  outputFileTracingRoot: path.join(__dirname, '../..'),
  // Share images read their fonts and logo from disk at request time.
  outputFileTracingIncludes: { '/**/opengraph-image*': ['./assets/og/**'] },
  transpilePackages: ['@polyperp/shared', '@polymarket/client'],
  // Rewards DB drivers run server-side only; PGlite ships WASM and is used in local dev.
  serverExternalPackages: ['postgres', '@electric-sql/pglite'],
  poweredByHeader: false,
  // A second local server (e.g. a test instance) can build into its own folder.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
  webpack: (config) => {
    config.externals.push('pino-pretty', 'lokijs', 'encoding');
    config.resolve.fallback = {
      ...config.resolve.fallback,
      '@react-native-async-storage/async-storage': false,
      '@x402/evm/upto/client': false,
      '@x402/evm/exact/client': false,
      '@x402/core/client': false,
      '@x402/svm/exact/client': false,
      '@x402/evm': false,
    };
    return config;
  },
};

module.exports = nextConfig;

// Optional Sentry wrapping — only when DSN is set (avoids build noise in local/dev)
try {
  if (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { withSentryConfig } = require('@sentry/nextjs/config');
    module.exports = withSentryConfig(nextConfig, {
      silent: true,
      widenClientFileUpload: true,
      webpack: { treeshake: { removeDebugLogging: true } },
    });
  }
} catch {
  module.exports = nextConfig;
}
