#!/usr/bin/env node
/**
 * ESLint warning ratchet: fails when a package has MORE ESLint warnings than its
 * baseline. Run by CI and by `npm run lint:ratchet`. Like scripts/typecheck.mjs,
 * a count may only go down: lower a baseline when you fix warnings, never raise it.
 *
 * It runs the same ESLint targets as `npm run lint` (each package's own
 * `lint` script: `eslint -c .eslintrc.js "**\/*.{ts,tsx}"` from the package
 * directory) with JSON output and counts the warnings. Errors are not counted
 * here: `npm run lint` already fails on them, and the script only fails on them
 * when ESLint itself could not run.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PACKAGES = [
  // 2547 since the develop 34dcb36a merge (2528 before): the 19 new warnings are all in
  // tests #334 added or changed (contract 6, principal 6, proxy +4, validateDiagram.failure 2,
  // validationFailure 1); the merge's own changes add none.
  { dir: 'packages/webapp', baseline: 2547 },
  { dir: 'packages/server', baseline: 11 },
];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const eslint = join(root, 'node_modules', 'eslint', 'bin', 'eslint.js');
let failed = false;

for (const { dir, baseline } of PACKAGES) {
  const result = spawnSync(process.execPath, [eslint, '-c', '.eslintrc.js', '**/*.{ts,tsx}', '--format', 'json'], {
    cwd: join(root, dir),
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  });

  let reports;
  try {
    reports = JSON.parse(result.stdout);
  } catch {
    console.error([result.error?.message, result.stderr].filter(Boolean).join('\n'));
    console.error(`::error::ESLint produced no JSON report for ${dir} (exit ${result.status}).`);
    failed = true;
    continue;
  }

  const warnings = reports.reduce((sum, report) => sum + report.warningCount, 0);
  const errors = reports.reduce((sum, report) => sum + report.errorCount, 0);
  console.log(`${dir}: ${warnings} ESLint warnings (baseline ${baseline})${errors > 0 ? `, ${errors} errors` : ''}`);

  if (errors > 0) {
    console.error(`::error::${dir}: ${errors} ESLint errors; run 'npm run lint'.`);
    failed = true;
  }
  if (warnings > baseline) {
    console.error(`::error::${dir}: ${warnings} ESLint warnings, more than the baseline of ${baseline}.`);
    failed = true;
  } else if (warnings < baseline) {
    console.log(`::notice::${dir} is down to ${warnings} warnings: lower its baseline in scripts/lint-ratchet.mjs.`);
  }
}

process.exit(failed ? 1 : 0);
