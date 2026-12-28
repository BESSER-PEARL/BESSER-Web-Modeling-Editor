/** The code that changes pages loads after the project: what is changed until then still reaches the pages. */
import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { beforeEach, expect, it } from 'vitest';
import { loadedPageTools, loadPageTools } from '../../../features/editors';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../shared/types/project';
import { store } from '../../store/store';
import { loadProjectThunk } from '../../store/workspaceSlice';
import { useAppNameInScreens } from '../useAppNameInScreens';
import { useProject } from '../useProject';
import { useStorageSync } from '../useStorageSync';

let updateProject: ReturnType<typeof useProject>['updateProject'];
const App = () => {
  useStorageSync();
  useAppNameInScreens();
  updateProject = useProject().updateProject;
  return null;
};

beforeEach(() => localStorage.clear());

it('follows two renames made before the page tools are there', async () => {
  const project = createDefaultProject('Online_Shop', '', '');
  const header = { tagName: 'h2', type: 'text', classes: ['screen-app-name'], components: [{ type: 'textnode', content: 'Online Shop' }] };
  project.diagrams.GUINoCodeDiagram[0].model = {
    pages: [{ id: 'p', frames: [{ component: { type: 'wrapper', components: [header] } }] }], styles: [],
  } as never;
  ProjectStorageRepository.saveProject(project);

  render(<Provider store={store}><App /></Provider>);
  expect(loadedPageTools()).toBeUndefined();
  await act(() => store.dispatch(loadProjectThunk(project.id)));
  act(() => updateProject({ name: 'Bakery' }));
  act(() => updateProject({ name: 'Corner Bakery' }));

  await act(async () => { await loadPageTools(); });
  await waitFor(() => expect(JSON.stringify(ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram[0].model))
    .toContain('"Corner Bakery"'));
});
