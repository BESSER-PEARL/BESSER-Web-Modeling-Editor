#!/usr/bin/env node
/**
 * Generates the v4 diagram model types from BESSER's JSON Schema of the diagram wire format
 * (deliverables CONTRACTS §2), the way `api:agent-types` does for the agent protocol.
 *
 * Input: src/main/shared/api/generated/diagram-v4.schema.json, a copy of the BESSER repo's
 * schemas/diagram-v4.schema.json (exported from backend/models/diagram_v4.py by
 * scripts/export_diagram_schema.py). Output, next to it:
 *   - diagram-v4.d.ts: the types
 *   - diagram-v4-version.ts: the schema version (`diagramSchemaVersion`)
 * CI regenerates both and fails on a difference. Run with `npm run api:diagram-types`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'json-schema-to-typescript';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/main/shared/api/generated');
const schema = JSON.parse(readFileSync(path.join(dir, 'diagram-v4.schema.json'), 'utf8'));

if (typeof schema.diagramSchemaVersion !== 'string') {
  throw new Error('diagram-v4.schema.json has no top-level "diagramSchemaVersion"');
}

// Pydantic gives every property a `title`; keep the definitions' titles (they name the
// interfaces) and drop the properties' (else each becomes a named alias).
const dropTitles = (node) => {
  if (Array.isArray(node)) return node.forEach(dropTitles);
  if (!node || typeof node !== 'object') return;
  delete node.title;
  Object.values(node).forEach(dropTitles);
};
for (const definition of Object.values(schema.$defs ?? {})) {
  Object.values(definition.properties ?? {}).forEach(dropTitles);
}

const banner = `/* eslint-disable */
/**
 * BESSER's v4 diagram model (React Flow \`{nodes, edges}\`), schema version ${schema.diagramSchemaVersion}.
 * Generated from diagram-v4.schema.json by \`npm run api:diagram-types\`; do not edit.
 */`;

const types = await compile(schema, 'DiagramV4', {
  bannerComment: banner,
  unreachableDefinitions: true,
  // The schema says where the format is open (extra fields allowed); elsewhere it is closed.
  additionalProperties: false,
  format: true,
  style: { singleQuote: true, printWidth: 120 },
});
writeFileSync(path.join(dir, 'diagram-v4.d.ts'), types);

writeFileSync(
  path.join(dir, 'diagram-v4-version.ts'),
  `${banner}

/** The diagram schema version the generated types describe (the schema's \`diagramSchemaVersion\`). */
export const DIAGRAM_SCHEMA_VERSION = '${schema.diagramSchemaVersion}';
`,
);
console.log(`diagram schema ${schema.diagramSchemaVersion}: wrote diagram-v4.d.ts and diagram-v4-version.ts`);
