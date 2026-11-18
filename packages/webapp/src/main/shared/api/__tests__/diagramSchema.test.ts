/**
 * The editor's own v4 diagram models against BESSER's diagram schema (deliverables CONTRACTS §2):
 * every UML template the webapp ships and every v3 fixture of the diagram library after the
 * library's own migration, as `importDiagram` hands them to the editor.
 */
import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import { importDiagram } from '@besser/wme';

import schema from '../generated/diagram-v4.schema.json';
import { DIAGRAM_SCHEMA_VERSION } from '../generated/diagram-v4-version';

const ajv = new Ajv2020({ strict: true, allErrors: true });
// The schema's top-level version field is data, not a keyword.
ajv.addKeyword('diagramSchemaVersion');
const validate = ajv.compile(schema);

const TEMPLATES = path.resolve(__dirname, '../../../templates/pattern');
const LIBRARY_FIXTURES = path.resolve(__dirname, '../../../../../../library/tests/fixtures/v3');

/** Diagram types the schema covers (GUI, quantum and Knowledge Graph keep their own formats). */
const UML_TYPES = new Set([
  'ClassDiagram',
  'ObjectDiagram',
  'StateMachineDiagram',
  'AgentDiagram',
  'UserDiagram',
  'NNDiagram',
  'BPMNDiagram',
  'ComponentDiagram',
  'DeploymentDiagram',
]);

interface Sample {
  name: string;
  model: unknown;
}

function templateSamples(): Sample[] {
  const samples: Sample[] = [];
  for (const group of fs.readdirSync(TEMPLATES)) {
    for (const file of fs.readdirSync(path.join(TEMPLATES, group))) {
      if (!file.endsWith('.json')) continue;
      const data = JSON.parse(fs.readFileSync(path.join(TEMPLATES, group, file), 'utf8'));
      const add = (name: string, model: { type?: string } | undefined) => {
        if (model && UML_TYPES.has(String(model.type))) samples.push({ name, model: importDiagram(model) });
      };
      if (data.project?.diagrams) {
        for (const [type, list] of Object.entries(
          data.project.diagrams as Record<string, Array<{ model?: { type?: string } }>>,
        )) {
          (list ?? []).forEach((diagram, i) => add(`${group}/${file} ${type}[${i}]`, diagram.model));
        }
      } else {
        add(`${group}/${file}`, data);
      }
    }
  }
  return samples;
}

function libraryFixtureSamples(): Sample[] {
  return fs
    .readdirSync(LIBRARY_FIXTURES)
    .filter((file) => file.endsWith('.json'))
    .map((file) => ({
      name: `library v3 ${file}`,
      model: importDiagram(JSON.parse(fs.readFileSync(path.join(LIBRARY_FIXTURES, file), 'utf8'))),
    }));
}

const describeErrors = (errors: typeof validate.errors) =>
  (errors ?? []).slice(0, 12).map((e) => `${e.instancePath || '/'} ${e.message}`);

/**
 * Known drift where the **schema** is wrong, reported to BESSER (deliverables/completion/CONTRACTS.md,
 * "Deviations"): the editor stores a StateTransition's `params` as an ordered string array
 * (library `versionConverter.ts`, `StateMachineDiagramEdgeEditPanel.tsx`), the schema allows only
 * the v3 dict. Each entry rewrites the model the way the schema expects and names what it changed,
 * so every other field is still checked; `the known drift is still there` fails once the schema
 * accepts the editor's form, and then the entry goes.
 */
function withoutKnownDrift(model: unknown): { model: unknown; drift: string[] } {
  const drift: string[] = [];
  const m = structuredClone(model) as { edges?: Array<{ type?: string; data?: { params?: unknown } }> };
  (m.edges ?? []).forEach((edge, i) => {
    if (edge.type === 'StateTransition' && Array.isArray(edge.data?.params)) {
      edge.data!.params = Object.fromEntries((edge.data!.params as string[]).map((p, j) => [String(j), p]));
      drift.push(`/edges/${i}/data/params`);
    }
  });
  return { model: m, drift };
}

describe('v4 diagram models against diagram-v4.schema.json', () => {
  it('is the schema version the generated types describe', () => {
    expect((schema as { diagramSchemaVersion: string }).diagramSchemaVersion).toBe(DIAGRAM_SCHEMA_VERSION);
  });

  const samples = [...templateSamples(), ...libraryFixtureSamples()];

  it('covers every UML diagram type the editor ships a sample of', () => {
    const types = new Set(samples.map((s) => (s.model as { type: string }).type));
    for (const type of [
      'ClassDiagram',
      'ObjectDiagram',
      'StateMachineDiagram',
      'AgentDiagram',
      'UserDiagram',
      'NNDiagram',
      'BPMNDiagram',
    ]) {
      expect(types).toContain(type);
    }
  });

  it.each(samples.map((s) => [s.name, s] as const))('%s', (_name, sample) => {
    const { model } = withoutKnownDrift(sample.model);
    const ok = validate(model);
    expect(ok ? [] : describeErrors(validate.errors)).toEqual([]);
  });

  it('the known drift is still there (remove the shim once the schema accepts params arrays)', () => {
    const drifting = samples.filter((s) => withoutKnownDrift(s.model).drift.length > 0);
    expect(drifting.map((s) => s.name).sort()).toEqual([
      'library v3 stateMachineDiagram.json',
      'statemachine/traficlight.json',
    ]);
    for (const sample of drifting) expect(validate(sample.model)).toBe(false);
  });
});
