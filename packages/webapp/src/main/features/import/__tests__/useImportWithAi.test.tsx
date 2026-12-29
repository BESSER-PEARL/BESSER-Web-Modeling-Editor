/** An import from a picture or a knowledge graph is added beside the diagrams of the project, and never over one. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getJsonModelFromImage = vi.hoisted(() => vi.fn());
const getJsonModelFromKg = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/api/conversion', () => ({ getJsonModelFromImage, getJsonModelFromKg }));
const recordDiagramCreated = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/traceability/traceStore', async (importOriginal) => ({ ...(await importOriginal<object>()), recordDiagramCreated }));
vi.mock('react-toastify', () => ({ toast: { info: vi.fn() } }));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => vi.fn(async () => undefined) }));

import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, isUMLModel, MAX_DIAGRAMS_PER_TYPE, type BesserProject } from '../../../shared/types/project';
import { useImportWithAi, type AiImportSource } from '../useImportWithAi';

const modelOf = (...names: string[]) => ({
  version: '4.0.0', type: 'ClassDiagram', edges: [], assessments: {},
  nodes: names.map((name) => ({ id: name, type: 'class', position: { x: 0, y: 0 }, width: 200, height: 100, data: { name, attributes: [], methods: [] } })),
});
const file = new File(['x'], 'club.png');

let project: BesserProject;
let saved: BesserProject | undefined;
const importFrom = (from: AiImportSource) => {
  const { result } = renderHook(() => useImportWithAi());
  return act(() => result.current(from, file, 'key'));
};

beforeEach(() => {
  vi.clearAllMocks();
  project = createDefaultProject('Shop', '', '');
  project.diagrams.ClassDiagram[0] = { ...project.diagrams.ClassDiagram[0], title: 'Domain', model: modelOf('Customer', 'Order') as never };
  saved = undefined;
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockImplementation(() => project);
  vi.spyOn(ProjectStorageRepository, 'loadProject').mockImplementation(() => project);
  vi.spyOn(ProjectStorageRepository, 'saveProject').mockImplementation((next) => { saved = next; });
  getJsonModelFromImage.mockResolvedValue({ title: 'Club', model: modelOf('Person') });
  getJsonModelFromKg.mockResolvedValue({ title: 'Ontology', model: modelOf('Person') });
});

describe('useImportWithAi', () => {
  it.each([['image', 'Club'], ['kg', 'Ontology']] as const)('adds the diagram read from %s and keeps the one that is open', async (from, title) => {
    await importFrom(from);
    expect(saved!.diagrams.ClassDiagram.map((diagram) => diagram.title)).toEqual(['Domain', title]);
    expect(saved!.diagrams.ClassDiagram[0]).toBe(project.diagrams.ClassDiagram[0]);
    expect(saved!.currentDiagramIndices.ClassDiagram).toBe(1);
    expect(saved!.currentDiagramType).toBe('ClassDiagram');
  });

  it('hands on what the backend left out', async () => {
    expect((await importFrom('image')).leftOut).toEqual([]);
    getJsonModelFromImage.mockResolvedValue({ title: 'Club', model: modelOf('Person'), warnings: [{ code: 'image-import', message: 'A dependency was left out.' }] });
    expect((await importFrom('image')).leftOut).toEqual(['A dependency was left out.']);
  });

  it('reads the picture alone: the open diagram is not sent to be merged', async () => {
    await importFrom('image');
    expect(getJsonModelFromImage).toHaveBeenCalledWith(file, 'key');
    expect(recordDiagramCreated.mock.calls[0][3]).toEqual({ generator: 'BESSER image-to-model import' }); // for the trace
  });

  it('does not call the AI model for a project without room', async () => {
    project.diagrams.ClassDiagram = Array.from({ length: MAX_DIAGRAMS_PER_TYPE }, (_, index) => ({ ...project.diagrams.ClassDiagram[0], id: `d${index}` }));
    await expect(importFrom('kg')).rejects.toThrow('maximum');
    expect(getJsonModelFromKg).not.toHaveBeenCalled();
  });

  it('stores an answer in the older format as v4, and refuses one that is no diagram', async () => {
    getJsonModelFromKg.mockResolvedValue({ title: 'Old', model: {
      version: '3.0.0', type: 'ClassDiagram', size: { width: 1, height: 1 }, interactive: { elements: {}, relationships: {} }, relationships: {}, assessments: {},
      elements: { a: { id: 'a', type: 'Class', name: 'Foo', owner: null, bounds: { x: 0, y: 0, width: 200, height: 100 }, attributes: [], methods: [] } },
    } });
    await importFrom('kg');
    expect(isUMLModel(saved!.diagrams.ClassDiagram[1].model)).toBe(true);

    saved = undefined;
    getJsonModelFromKg.mockResolvedValue({ title: 'Broken', model: { type: 'ClassDiagram' } });
    await expect(importFrom('kg')).rejects.toThrow('Invalid diagram');
    expect(saved).toBeUndefined();
  });
});
