const path = require('path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Monorepo: trace files from workspace root (hoisted next / shared package)
  outputFileTracingRoot: path.join(__dirname, '../..'),
  transpilePackages: ['@polyperp/shared', '@polymarket/client'],
  // Rewards DB drivers run server-side only; PGlite ships WASM and is used in local dev.
  serverExternalPackages: ['postgres', '@electric-sql/pglite'],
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
      disableLogger: true,
    });
  }
} catch {
  module.exports = nextConfig;
}
