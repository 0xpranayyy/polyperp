const path = require('path');

/**
 * Baseline security headers. The CSP here only restricts framing, plugins and
 * <base>, which cannot break wallet or market integrations; a full script/connect
 * allow-list should follow once production traffic shows every origin in use.
 */
const SECURITY_HEADERS = [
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
    const { withSentryConfig } = require('@sentry/nextjs');
    module.exports = withSentryConfig(nextConfig, {
      silent: true,
      widenClientFileUpload: true,
      webpack: { treeshake: { removeDebugLogging: true } },
    });
  }
} catch {
  module.exports = nextConfig;
}
