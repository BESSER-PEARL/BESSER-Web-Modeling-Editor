/** A rename in the top bar or in the project settings reaches the app's screens as well as the project. */
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';
import { beforeEach, expect, it } from 'vitest';
import { store } from '../../store/store';
import { loadProjectThunk } from '../../store/workspaceSlice';
import { createDefaultProject } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { useProject } from '../useProject';
import { useStorageSync } from '../useStorageSync';

const header = (name: string) => ({ tagName: 'h2', type: 'text', classes: ['screen-app-name'], components: [{ type: 'textnode', content: name }] });

beforeEach(() => localStorage.clear());

it('renames the project and the header of its screens', async () => {
  const project = createDefaultProject('Online_Shop', '', '');
  project.diagrams.GUINoCodeDiagram[0].model = {
    pages: [{ id: 'p1', frames: [{ component: { type: 'wrapper', components: [header('Online Shop')] } }] }], styles: [],
  } as any;
  ProjectStorageRepository.saveProject(project);
  await store.dispatch(loadProjectThunk(project.id));

  const { result } = renderHook(() => { useStorageSync(); return useProject(); }, {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  });
  act(() => result.current.updateProject({ name: 'Corner Bakery' }));

  const saved = ProjectStorageRepository.loadProject(project.id)!;
  for (const copy of [saved, result.current.currentProject!]) {
    expect(copy.name).toBe('Corner_Bakery');
    expect(JSON.stringify(copy.diagrams.GUINoCodeDiagram[0].model)).toContain('"content":"Corner Bakery"');
  }
});
