#!/usr/bin/env node
/**
 * Generates the modeling agent's WebSocket protocol types from its JSON
 * Schema, the way `api:types` does for the backend's OpenAPI schema.
 *
 * Input: src/main/features/assistant/services/generated/agent-protocol.schema.json,
 * a copy of the modeling-agent repo's schemas/agent-protocol.schema.json (written
 * there from src/protocol/wire.py). Output, next to it:
 *   - agent-protocol.d.ts: the wire types
 *   - agent-protocol-version.ts: the protocol version the types describe
 * CI regenerates both and fails on a difference. Run with `npm run api:agent-types`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'json-schema-to-typescript';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/main/features/assistant/services/generated');
const schema = JSON.parse(readFileSync(path.join(dir, 'agent-protocol.schema.json'), 'utf8'));

if (typeof schema.protocolVersion !== 'string') {
  throw new Error('agent-protocol.schema.json has no top-level "protocolVersion"');
}

// Pydantic gives every property a `title`; json-schema-to-typescript would turn
// each one into a named alias (`Title`, `Model`, ...). Keep the definitions'
// titles (they name the interfaces) and drop the properties'.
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
 * The modeling agent's WebSocket protocol, version ${schema.protocolVersion}.
 * Generated from agent-protocol.schema.json by \`npm run api:agent-types\`; do not edit.
 */`;

const types = await compile(schema, 'AgentProtocol', {
  bannerComment: banner,
  // Every definition, not only those the root union reaches.
  unreachableDefinitions: true,
  // Objects are closed unless the schema says otherwise (the outbound actions do).
  additionalProperties: false,
  format: true,
  style: { singleQuote: true, printWidth: 120 },
});
writeFileSync(path.join(dir, 'agent-protocol.d.ts'), types);

writeFileSync(
  path.join(dir, 'agent-protocol-version.ts'),
  `${banner}

/** The agent protocol version the generated types describe (the schema's \`protocolVersion\`). */
export const AGENT_PROTOCOL_VERSION = '${schema.protocolVersion}';
`,
);
console.log(`agent protocol ${schema.protocolVersion}: wrote agent-protocol.d.ts and agent-protocol-version.ts`);
