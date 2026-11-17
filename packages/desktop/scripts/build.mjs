// Builds the main process and the two preloads into dist-electron/ with Vite (library mode,
// CommonJS for Electron). Each preload is its own build so it is a single self-contained
// file: a sandboxed preload can only require('electron'), never a shared chunk.
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');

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
