/** The push dialog's "Save the assistant chat in the repository" is kept on the project (gap G41). */
import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it } from 'vitest';

import { setPublishAssistantConversation, workspaceReducer } from '../workspaceSlice';
import { createDefaultProject, publishesAssistantConversation } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';

beforeEach(() => localStorage.clear());

describe('setPublishAssistantConversation', () => {
  it('keeps the choice on the open project and saves it', () => {
    const project = createDefaultProject('Shop', '', 'me');
    expect(publishesAssistantConversation(project)).toBe(true);
    ProjectStorageRepository.saveProject(project);
    const store = configureStore({
      reducer: { workspace: workspaceReducer },
      preloadedState: { workspace: { ...workspaceReducer(undefined, { type: 'init' }), project } },
    });

    store.dispatch(setPublishAssistantConversation({ projectId: project.id, publish: false }));

    expect(publishesAssistantConversation(store.getState().workspace.project!)).toBe(false);
    expect(ProjectStorageRepository.loadProject(project.id)?.settings.publishAssistantConversation).toBe(false);
  });
});
