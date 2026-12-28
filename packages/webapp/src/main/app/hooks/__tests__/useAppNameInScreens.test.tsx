/** The header of the app's screens follows the app's name, wherever in the editor the name is changed. */
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { store } from '../../store/store';
import {
  addDiagramThunk, loadProjectThunk, renameDiagramThunk, selectProject, updateDiagramModelThunk, updateDiagramReferencesThunk,
} from '../../store/workspaceSlice';
import { createDefaultProject } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { loadPageTools } from '../../../features/editors';
import { ProjectSettingsPanel } from '../../../features/project/ProjectSettingsPanel';
import { useAppNameInScreens } from '../useAppNameInScreens';
import { useProject } from '../useProject';
import { useStorageSync } from '../useStorageSync';

/** A page with a header as a B-UML file or an earlier version gives it: without a note of whose text it is. */
const page = (id: string, header: string) => ({
  id, frames: [{ component: { type: 'wrapper', components: [
    { tagName: 'h2', type: 'text', classes: ['screen-app-name'], components: [{ type: 'textnode', content: header }] },
  ] } }],
});

let updateProject: ReturnType<typeof useProject>['updateProject'];

/** Open a project with one page per header, in an app that shows the project settings. */
async function openProject(name: string, classTitle: string, headers: string[]) {
  const project = createDefaultProject(name, '', '');
  project.diagrams.ClassDiagram[0].title = classTitle;
  project.diagrams.GUINoCodeDiagram[0].model = { pages: headers.map((header, i) => page(`p${i}`, header)), styles: [] } as any;
  ProjectStorageRepository.saveProject(project);
  await act(() => store.dispatch(loadProjectThunk(project.id)));
  return project.id;
}

const App = () => {
  useStorageSync();
  useAppNameInScreens();
  updateProject = useProject().updateProject;
  return <ProjectSettingsPanel />;
};
const renderApp = () => render(<Provider store={store}><MemoryRouter><App /></MemoryRouter></Provider>);

/** The headers in storage, which a generation reads, after checking that the store holds the same. */
const headers = (projectId: string) => {
  const read = (project: any) => project.diagrams.GUINoCodeDiagram[0].model.pages.map((p: any) => p.frames[0].component.components[0].components[0].content);
  const stored = read(ProjectStorageRepository.loadProject(projectId));
  expect(read(selectProject(store.getState()))).toEqual(stored);
  return stored;
};

// The app loads them when a project opens
beforeAll(async () => { await loadPageTools(); });
beforeEach(() => localStorage.clear());

it('the project is renamed', async () => {
  const id = await openProject('Online_Shop', 'Orders', ['Online Shop']);
  renderApp();
  act(() => updateProject({ name: 'Corner Bakery' }));
  expect(ProjectStorageRepository.loadProject(id)!.name).toBe('Corner_Bakery');
  expect(headers(id)).toEqual(['Corner Bakery']);
});

it('a name is typed in the project settings, letter by letter: a header written by hand stays', async () => {
  const id = await openProject('Online_Shop', 'Orders', ['Online Shop', 'Shop']);
  renderApp();
  const input = screen.getByLabelText(/Project name/i) as HTMLInputElement;
  for (const typed of ['', 'S', 'Sh', 'Sho', 'Shop', 'Shopl', 'Shoply']) fireEvent.change(input, { target: { value: typed } });
  expect(input.value).toBe('Shoply');
  expect(headers(id)).toEqual(['Shoply', 'Shop']);
});

it('the class diagram that names the app gets a new title, or another one is chosen', async () => {
  const id = await openProject('New_Project', 'Library', ['Library']);
  renderApp();
  await act(() => store.dispatch(renameDiagramThunk({ diagramType: 'ClassDiagram', index: 0, newTitle: 'Corner Bakery' })));
  expect(headers(id)).toEqual(['Corner Bakery']);
  await act(() => store.dispatch(updateDiagramModelThunk({ title: 'Corner Shop' })));
  expect(headers(id)).toEqual(['Corner Shop']);

  await act(() => store.dispatch(addDiagramThunk({ diagramType: 'ClassDiagram', title: 'Orders' })));
  const orders = ProjectStorageRepository.loadProject(id)!.diagrams.ClassDiagram[1];
  await act(() => store.dispatch(updateDiagramReferencesThunk({ diagramType: 'GUINoCodeDiagram', diagramIndex: 0, references: { ClassDiagram: orders.id } })));
  expect(headers(id)).toEqual(['Orders']);
});

it('another project is opened: neither one changes', async () => {
  const shop = await openProject('Online_Shop', 'Orders', ['Online Shop']);
  renderApp();
  const bakery = await openProject('Corner_Bakery', 'Orders', ['Online Shop']);
  expect(headers(bakery)).toEqual(['Online Shop']);
  expect(ProjectStorageRepository.loadProject(shop)!.diagrams.GUINoCodeDiagram[0].model).toEqual({ pages: [page('p0', 'Online Shop')], styles: [] });
});
