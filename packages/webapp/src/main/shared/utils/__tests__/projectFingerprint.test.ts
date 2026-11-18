import { describe, expect, it } from 'vitest';

import { projectFingerprint } from '../projectFingerprint';
import type { BesserProject } from '../../types/project';

const project = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
    name: 'Library',
    description: '',
    currentDiagramType: 'ClassDiagram',
    currentDiagramIndices: { ClassDiagram: 0 },
    diagrams: {
      ClassDiagram: [{ id: 'd1', title: 'Main', lastUpdate: '2026-01-01', model: { nodes: [], edges: [] } }],
    },
    settings: { autoSave: true },
    ...overrides,
  }) as unknown as BesserProject;

describe('projectFingerprint', () => {
  it('is stable across key order, timestamps and which diagram is open', () => {
    const a = projectFingerprint(project());
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(projectFingerprint(project({ currentDiagramIndices: { ClassDiagram: 3 } }))).toBe(a);
    expect(
      projectFingerprint(
        project({
          diagrams: {
            ClassDiagram: [{ model: { edges: [], nodes: [] }, title: 'Main', lastUpdate: 'later', id: 'd1' }],
          },
        }),
      ),
    ).toBe(a);
  });

  it('changes with the content', () => {
    const a = projectFingerprint(project());
    expect(projectFingerprint(project({ name: 'Library 2' }))).not.toBe(a);
    expect(
      projectFingerprint(
        project({
          diagrams: { ClassDiagram: [{ id: 'd1', title: 'Main', model: { nodes: [{ id: 'n' }], edges: [] } }] },
        }),
      ),
    ).not.toBe(a);
  });
});
