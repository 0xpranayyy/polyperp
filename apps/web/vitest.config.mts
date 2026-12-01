import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Templates and components are TSX; tsconfig keeps JSX for Next, so transform it here.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // `server-only` throws outside a React Server Component bundle.
      'server-only': fileURLToPath(new URL('./src/test/server-only-stub.ts', import.meta.url)),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // The PGlite-backed integration suite exhausts local resources when Vitest
    // fans out across every host CPU. Keep CI deterministic and avoid timeouts.
    maxWorkers: 2,
  },
});
