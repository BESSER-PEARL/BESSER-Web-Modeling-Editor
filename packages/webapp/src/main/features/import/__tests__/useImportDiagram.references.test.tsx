/**
 * An imported class diagram becomes the current one. The pages and object diagrams that name no class diagram keep the
 * one they used; in a new project that one is empty, and they use the imported diagram.
 */
import type { UMLModel } from '@besser/wme';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => vi.fn(async () => undefined) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));

import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, getReferencedDiagram, type BesserProject } from '../../../shared/types/project';
import { useImportDiagramToProject } from '../useImportDiagram';

const model = {
  version: '4.0.0',
  type: 'ClassDiagram',
  nodes: [{ id: 'a', type: 'class', position: { x: 0, y: 0 }, width: 160, height: 60, data: { name: 'Order' } }],
  edges: [],
  assessments: {},
};

let project: BesserProject;
let saved: BesserProject | undefined;

beforeEach(() => {
  project = createDefaultProject('Shop', '', '');
  saved = undefined;
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockImplementation(() => project);
  vi.spyOn(ProjectStorageRepository, 'saveProject').mockImplementation((next) => {
    saved = next;
  });
});

async function usedAfterImport(): Promise<(string | undefined)[]> {
  const { result } = renderHook(() => useImportDiagramToProject());
  const file = new File([JSON.stringify({ id: 'x', title: 'Orders', model })], 'orders.json', {
    type: 'application/json',
  });
  await act(async () => {
    await result.current(file);
  });
  return [saved!.diagrams.GUINoCodeDiagram[0], saved!.diagrams.ObjectDiagram[0]].map(
    (user) => getReferencedDiagram(saved!, user, 'ClassDiagram')?.title,
  );
}

it('gives the pages of a new project the diagram that was imported', async () => {
  expect(await usedAfterImport()).toEqual(['Orders', 'Orders']);
});

it('leaves the pages on the class diagram they used', async () => {
  project.diagrams.ClassDiagram[0] = {
    ...project.diagrams.ClassDiagram[0],
    title: 'Shop',
    model: model as unknown as UMLModel,
  };
  expect(await usedAfterImport()).toEqual(['Shop', 'Shop']);
});
