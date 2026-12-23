/**
 * GrapesJS fires `storage:end` after every store, a failed or refused one included, and that event set the badge to
 * "Saved": the user saw their work as saved while none of it was.
 */
import grapesjs from 'grapesjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject, createEmptyDiagram } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { setupProjectStorageIntegration } from '../GraphicalUIEditor';

const openEditor = () => {
  const project = createDefaultProject('P', '', 'me');
  project.currentDiagramType = 'GUINoCodeDiagram';
  project.diagrams.GUINoCodeDiagram.push(createEmptyDiagram('Second', null, 'gui'));
  ProjectStorageRepository.saveProject(project);

  const editor = grapesjs.init({ headless: true, storageManager: { type: 'remote', autoload: false, autosave: false } });
  const setSaveStatus = vi.fn();
  setupProjectStorageIntegration(editor, setSaveStatus, { current: null }, { current: null });
  return { project, editor, setSaveStatus };
};

describe('GUI editor save status', () => {
  beforeEach(() => localStorage.clear());

  it('says saved after a save', async () => {
    const { editor, setSaveStatus } = openEditor();

    await editor.store();

    expect(setSaveStatus).toHaveBeenLastCalledWith('saved');
  });

  it('does not say saved when the save was refused because another diagram is active', async () => {
    const { project, editor, setSaveStatus } = openEditor();
    ProjectStorageRepository.switchDiagramIndex(project.id, 'GUINoCodeDiagram', 1);

    await editor.store();

    expect(setSaveStatus).toHaveBeenLastCalledWith('error');
  });

  it('does not say saved when the browser storage refused the save', async () => {
    const { editor, setSaveStatus } = openEditor();
    vi.spyOn(ProjectStorageRepository, 'updateDiagram').mockImplementationOnce(() => {
      throw new Error('full');
    });

    await editor.store();

    expect(setSaveStatus).toHaveBeenLastCalledWith('error');
  });
});
