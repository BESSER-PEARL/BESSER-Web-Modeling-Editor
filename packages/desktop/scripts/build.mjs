// Builds the main process and the two preloads into dist-electron/ with Vite (library mode,
// CommonJS for Electron). Each preload is its own build so it is a single self-contained
// file: a sandboxed preload can only require('electron'), never a shared chunk.
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

import { describeFeatureFlags, isReleaseBuild, resolveFeatureFlags } from './features.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');
const release = isReleaseBuild(process.argv, process.env);
// Baked into the main process; see scripts/features.mjs before turning one on in a release.
const features = resolveFeatureFlags(process.env);
console.log(describeFeatureFlags(features, { release }));
if (release && Object.values(features).some(Boolean)) {
  console.warn('WARNING: this release build enables a CLI assistant engine; see scripts/features.mjs before shipping it.');
}

const external = ['electron', 'electron-updater', ...builtinModules, ...builtinModules.map((name) => `node:${name}`)];

const entries = [
  { name: 'main', entry: 'src/main.ts' },
  { name: 'preload', entry: 'src/preload.ts' },
  { name: 'pagesPreload', entry: 'src/pagesPreload.ts' },
];

for (const [index, { name, entry }] of entries.entries()) {
  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    define: { __BESSER_FEATURES__: JSON.stringify(features) },
    build: {
      outDir: 'dist-electron',
      emptyOutDir: index === 0,
      target: 'node22',
      minify: false,
      sourcemap: true,
      reportCompressedSize: false,
      lib: { entry: path.join(root, entry), formats: ['cjs'], fileName: () => `${name}.cjs` },
      rollupOptions: { external, output: { inlineDynamicImports: true } },
      watch: watch ? {} : null,
    },
  });
  console.log(`built dist-electron/${name}.cjs`);
}
