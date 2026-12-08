import { describe, expect, it, vi } from 'vitest';

import { createDefaultProject } from '../../../types/project';
import { RunDiagramGoneError, RunDiagramInvalidError, withRunClassDiagram } from '../runClassDiagram';

vi.mock('@besser/wme', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@besser/wme')>()),
  liftV3ToV4: () => {
    throw new TypeError('cannot migrate');
  },
}));

describe('withRunClassDiagram with a malformed run export', () => {
  it('throws a typed error with a message instead of the migration failure', () => {
    const project = createDefaultProject('Shop', '', 'me');
    const diagram = project.diagrams.ClassDiagram[0];
    // A v3 export the migration cannot read.
    const broken = {
      version: '3.0.0',
      type: 'ClassDiagram',
      size: { width: 1, height: 1 },
      elements: {},
      relationships: {},
      interactive: { elements: {}, relationships: {} },
      assessments: {},
    };
    const run = {
      diagrams: { ClassDiagram: [{ id: diagram.id, title: 'x', model: broken }] },
      currentDiagramIndices: { ClassDiagram: 0 },
    };

    let error: unknown;
    try {
      withRunClassDiagram(project, run);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(RunDiagramInvalidError);
    expect(error).toBeInstanceOf(RunDiagramGoneError);
    expect((error as Error).message).toBeTruthy();
  });
});
