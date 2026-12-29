/** A new name of the app or of a class reaches the pages at once, also while the page tools are still loading. */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadPageTools } from '../../../features/editors';
import { setProjectWithClasses } from '../../../features/editors/gui/__tests__/projectWithClasses';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../shared/types/project';
import { store } from '../../store/store';
import { loadProjectThunk, updateDiagramModelThunk } from '../../store/workspaceSlice';
import { useAppNameInScreens } from '../useAppNameInScreens';
import { useProject } from '../useProject';
import { useScreensFollowModel } from '../useScreensFollowModel';
import { useStorageSync } from '../useStorageSync';

const download = vi.hoisted(() => {
  let arrive = () => {};
  return { done: new Promise<void>((resolve) => { arrive = resolve; }), arrive: () => arrive() };
});
vi.mock('../../../features/editors/gui/pageTools', async (original) => {
  await download.done;
  return original();
});

let updateProject: ReturnType<typeof useProject>['updateProject'];
const App = () => {
  useStorageSync();
  useAppNameInScreens();
  useScreensFollowModel();
  updateProject = useProject().updateProject;
  return null;
};
const startApp = () => render(<Provider store={store}><App /></Provider>);
const open = (id: string) => act(() => store.dispatch(loadProjectThunk(id)));

const header = { tagName: 'h2', type: 'text', classes: ['screen-app-name'], components: [{ type: 'textnode', content: 'Library' }] };
const table = {
  type: 'table',
  attributes: { 'data-source': 'Author', columns: [{ field: 'Book', label: 'Book', columnType: 'lookup', lookupEntity: 'Book', lookupField: 'title' }] },
};
let id: string;

beforeEach(async () => {
  // The end at Book has no role, so that the pages call it by the name of the class
  setProjectWithClasses(
    { Author: { attributes: [['name', 'str']] }, Book: { attributes: [['title', 'str']] } },
    [[['Author', 'writer', '1'], ['Book', '', '0..*']]],
  );
  const project = ProjectStorageRepository.getCurrentProject()!;
  project.name = 'Library';
  project.diagrams.GUINoCodeDiagram[0].model = {
    pages: [{ id: 'p', frames: [{ component: { type: 'wrapper', components: [header, table] } }] }], styles: [], assets: [], symbols: [],
  } as never;
  ProjectStorageRepository.saveProject(project);
  id = project.id;
  startApp();
  await open(id);
});
afterEach(cleanup);

const renameApp = () => act(() => updateProject({ name: 'Bakery' }));
const renameClass = () => {
  const model = structuredClone(ProjectStorageRepository.loadProject(id)!.diagrams.ClassDiagram[0].model) as any;
  model.nodes.find((node: any) => node.id === 'Book').data.name = 'Novel';
  return act(() => store.dispatch(updateDiagramModelThunk({ model })));
};
const shown = (project: BesserProject) => {
  const [title, list] = (project.diagrams.GUINoCodeDiagram[0].model as any).pages[0].frames[0].component.components;
  return { app: title.components[0].content, column: list.attributes.columns[0].field };
};
const stored = () => shown(ProjectStorageRepository.loadProject(id)!);

it('the project is switched before the tools are there', async () => {
  const other = createDefaultProject('Other', '', '');
  renameApp();
  await renameClass();
  ProjectStorageRepository.saveProject(other);
  await open(other.id);
  expect(stored()).toEqual({ app: 'Bakery', column: 'Novel' });
});

it('the page is loaded again before the tools are there', async () => {
  renameApp();
  cleanup();
  startApp();
  await open(id);
  expect(stored()).toEqual({ app: 'Bakery', column: 'Book' });
});

it('both are renamed in one change', async () => {
  const project = structuredClone(ProjectStorageRepository.loadProject(id)!);
  project.name = 'Bakery';
  (project.diagrams.ClassDiagram[0].model as any).nodes[1].data.name = 'Novel';
  ProjectStorageRepository.saveProject(project);
  await open(id);
  expect(stored()).toEqual({ app: 'Bakery', column: 'Novel' });
});

// The last one: from here on the tools are there
it('both are renamed, then the tools arrive', async () => {
  renameApp();
  await renameClass();
  download.arrive();
  await act(async () => { await loadPageTools(); });
  expect(stored()).toEqual({ app: 'Bakery', column: 'Novel' });
});
