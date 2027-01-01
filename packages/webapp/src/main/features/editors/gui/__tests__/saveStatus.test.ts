/**
 * GrapesJS fires `storage:end` after every store, a failed or refused one included, and that event set the badge to
 * "Saved": the user saw their work as saved while none of it was.
 */
import grapesjs from 'grapesjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject, createEmptyDiagram } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { saveToDiagram, setupProjectStorageIntegration } from '../GraphicalUIEditor';

const openEditor = async () => {
  const project = createDefaultProject('P', '', 'me');
  project.currentDiagramType = 'GUINoCodeDiagram';
  project.diagrams.GUINoCodeDiagram.push(createEmptyDiagram('Second', null, 'gui'));
  ProjectStorageRepository.saveProject(project);

  const editor = grapesjs.init({ headless: true, storageManager: { type: 'remote', autoload: false, autosave: false } });
  const setSaveStatus = vi.fn();
  setupProjectStorageIntegration(editor, setSaveStatus, { current: null }, { current: null });
  await editor.load(); // it saves only what it has loaded
  return { project, editor, setSaveStatus };
};

describe('GUI editor save status', () => {
  beforeEach(() => localStorage.clear());

  it('says saved after a save', async () => {
    const { editor, setSaveStatus } = await openEditor();

    await editor.store();

    expect(setSaveStatus).toHaveBeenLastCalledWith('saved');
  });

  it('does not say saved when the save was refused because another diagram is active', async () => {
    const { project, editor, setSaveStatus } = await openEditor();
    ProjectStorageRepository.switchDiagramIndex(project.id, 'GUINoCodeDiagram', 1);

    await editor.store();

    expect(setSaveStatus).toHaveBeenLastCalledWith('error');
  });

  it('does not say saved when the browser storage refused the save', async () => {
    const { editor, setSaveStatus } = await openEditor();
    vi.spyOn(ProjectStorageRepository, 'updateDiagram').mockImplementationOnce(() => {
      throw new Error('full');
    });

    await editor.store();

    expect(setSaveStatus).toHaveBeenLastCalledWith('error');
  });

  // Live: importing the B-UML export of the open project put the old canvas over the imported screens.
  it('an editor never saves into an imported copy, which has the same diagram ids', async () => {
    const { project, editor } = await openEditor();
    const copy = { ...structuredClone(project), id: 'copy' };
    ProjectStorageRepository.saveProject(copy);
    const [diagram] = project.diagrams.GUINoCodeDiagram;
    editor.setComponents('<p>typed last</p>');

    await editor.store();
    saveToDiagram(editor, project.id, diagram.id);

    expect(ProjectStorageRepository.getLatestProjectId()).toBe('copy');
    expect(ProjectStorageRepository.loadProject('copy')!.diagrams.GUINoCodeDiagram).toEqual(copy.diagrams.GUINoCodeDiagram);
    const saved = ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram;
    expect(JSON.stringify(saved[0].model)).toContain('typed last');
  });
});
