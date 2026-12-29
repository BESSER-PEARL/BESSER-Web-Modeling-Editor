/** What the first visit downloads: the start page must not wait for editors that nobody has opened. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const MAIN = path.resolve(__dirname, '../..');
/** The entry, and what it loads at once when no project is open. */
const START = [
  'index.tsx', 'features/project/ProjectHubDialog.tsx',
  'features/assistant/components/AssistantWidget.tsx', 'features/assistant/components/AssistantWorkspaceDrawer.tsx',
  'features/spec-driven/components/SpecDrivenKeyDialogHost.tsx', 'features/github/dialogs/SpecDrivenPushDialogHost.tsx',
];
// `import x from`, `export x from` and `import 'x'`, but neither `import type` nor `import()`
const STATIC_IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;

const resolveFile = (from: string, name: string): string | undefined => {
  const target = name.startsWith('.') ? path.resolve(path.dirname(from), name)
    : name.startsWith('@/') ? path.resolve(MAIN, '..', name.slice(2)) : undefined;
  return target && ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => target + end)
    .find((file) => existsSync(file) && statSync(file).isFile());
};

/** Each file and package that comes with `START`, with the file that imports it. */
function startPageCode(): Map<string, string> {
  const found = new Map<string, string>();
  const queue = START.map((file) => path.join(MAIN, file));
  queue.forEach((file) => found.set(file, 'start'));
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (!/\.tsx?$/.test(file)) continue;
    for (const [, name] of readFileSync(file, 'utf8').matchAll(STATIC_IMPORT)) {
      const target = resolveFile(file, name) ?? name;
      if (found.has(target)) continue;
      found.set(target, file);
      if (path.isAbsolute(target)) queue.push(target);
    }
  }
  return found;
}

/** The small part of the page editor that carries a new name into the pages: a rename must not wait for a download. */
const RENAMES = [
  'appNameInProject', 'followModelInProject', 'followModel', 'diagram-helpers', 'utils/chartBinding', 'utils/classBindingHelpers',
  'utils/columnEdits', 'utils/conditions', 'utils/fieldOptions', 'utils/modelNames', 'utils/recordRelations', 'utils/references',
  'utils/traitValues',
].map((name) => path.join(MAIN, `features/editors/gui/${name}.ts`));

it('leaves the code editor, the page editor and the YAML parser for later', () => {
  const code = startPageCode();
  expect(code.size).toBeGreaterThan(300); // the walk works
  const early = [...code].filter(([name]) => /codemirror|^js-yaml|^leaflet|^grapesjs|editors\/gui\//.test(name) && !RENAMES.includes(name))
    .map(([name, from]) => `${path.relative(MAIN, from)} imports ${path.isAbsolute(name) ? path.relative(MAIN, name) : name}`);
  expect(early).toEqual([]);
});
