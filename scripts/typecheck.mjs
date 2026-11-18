#!/usr/bin/env node
/**
 * Type check ratchet: fails when a project has MORE TypeScript errors than its
 * baseline. Run by CI and by `npm run typecheck`.
 *
 * - packages/webapp/tsconfig.json also type-checks the library's sources it
 *   imports, under the webapp's settings.
 * - packages/library/tsconfig.test.json type-checks the library with its tests.
 * - packages/server/tsconfig.typecheck.json type-checks the server (its build config compiles
 *   the library's browser code under `lib: es2022`, ~800 errors that said nothing).
 *
 * Both are at 0: the last webapp error (vitest.config.ts) went away when the
 * library moved to the webapp's vite 7, so one vite is installed. A count may
 * only go down: lower a baseline when you fix errors, never raise it.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PROJECTS = [
  { project: 'packages/webapp/tsconfig.json', baseline: 0 },
  { project: 'packages/library/tsconfig.test.json', baseline: 0 },
  // The server's sources (and the library code they import, with the DOM lib it is written
  // for). The one error: autoLayout.ts's `new URL(..., import.meta.url)` ELK worker, which a
  // CommonJS target cannot type; webpack bundles it, and the server never lays out a diagram.
  { project: 'packages/server/tsconfig.typecheck.json', baseline: 1 },
];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
let failed = false;

for (const { project, baseline } of PROJECTS) {
  const result = spawnSync(process.execPath, [tsc, '--noEmit', '-p', project], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const errors = (result.stdout ?? '').split('\n').filter((line) => line.includes('error TS'));
  console.log(`${project}: ${errors.length} TypeScript errors (baseline ${baseline})`);

  // A crash, a missing install or a config error (a diagnostic without a file position)
  // means the project was not checked: never count that as "few errors".
  const notChecked = errors.filter((line) => !/\(\d+,\d+\): error TS/.test(line));
  if (result.error || notChecked.length > 0 || (result.status !== 0 && errors.length === 0)) {
    console.error([result.error?.message, result.stderr, ...notChecked].filter(Boolean).join('\n'));
    console.error(`::error::tsc could not type-check ${project} (exit ${result.status}).`);
    failed = true;
    continue;
  }
  if (errors.length > baseline) {
    console.error(errors.slice(-50).join('\n'));
    console.error(`::error::${project}: ${errors.length} TypeScript errors, more than the baseline of ${baseline}.`);
    failed = true;
  } else if (errors.length < baseline) {
    console.log(`::notice::${project} is down to ${errors.length} errors: lower its baseline in scripts/typecheck.mjs.`);
  }
}

process.exit(failed ? 1 : 0);
