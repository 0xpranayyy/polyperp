/**
 * Build: bundle the server and the authorise CLI into ESM files Node can run
 * directly.
 *
 * Why a bundle rather than `tsx src/index.ts`:
 *
 * The order path and the market-data adapters are imported from `apps/web`
 * rather than duplicated, through the `@/*` tsconfig alias. apps/web has no
 * `"type": "module"`, so a TS-on-the-fly runner treats those files as CommonJS
 * and `require()`s @polymarket/client — which is ESM-only, and whose own
 * dependency chain has no CommonJS entry point at all. Resolving the alias and
 * the module format at build time removes both problems, and leaves a real
 * artifact to launch instead of a transpile-on-start.
 *
 * Dependencies stay external: they are loaded from node_modules by Node's own
 * ESM resolver, so the ESM-only venue SDK behaves exactly as it does in the
 * browser build.
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const webSrc = resolve(root, '../web/src');

/** Anything that is not relative and not the `@/` alias is loaded from node_modules. */
const externalizeDependencies = {
  name: 'externalize-dependencies',
  setup(buildContext) {
    buildContext.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind === 'entry-point') return null;
      const path = args.path;
      if (path.startsWith('@/') || path.startsWith('.') || path.startsWith('/')) return null;
      return { external: true, path };
    });
  },
};

const result = await build({
  entryPoints: {
    index: resolve(root, 'src/index.ts'),
    authorize: resolve(root, 'src/authorize.ts'),
    login: resolve(root, 'src/login.ts'),
  },
  outdir: resolve(root, 'dist'),
  outExtension: { '.js': '.mjs' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  logLevel: 'warning',
  alias: { '@': webSrc },
  plugins: [externalizeDependencies],
  banner: {
    js: '// Built from apps/mcp/src by apps/mcp/scripts/build.mjs. Do not edit.',
  },
});

if (result.errors.length > 0) process.exit(1);
process.stdout.write('built dist/index.mjs, dist/authorize.mjs and dist/login.mjs\n');
