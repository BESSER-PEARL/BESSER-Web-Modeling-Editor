/**
 * A project's test app is kept beside the project, so its key reaches no JSON
 * export, GitHub save or generation request, and is forgotten with the project.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearProjectTestApp,
  getProjectTestApp,
  readAppPreviewWidth,
  setProjectTestApp,
  writeAppPreviewWidth,
} from '../testAppStorage';
import { ProjectStorageRepository } from '../ProjectStorageRepository';
import { createDefaultProject } from '../../../types/project';
import { buildProjectExportEnvelope, buildProjectPayloadForBackend } from '../../../utils/projectExportUtils';

const APP = {
  name: 'abc123def456',
  key: 'k'.repeat(64),
  url: 'https://abc123def456.apps.example.org',
  source: 'agent_run' as const,
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('testAppStorage', () => {
  it('keeps name, key and url per project, and forgets them', () => {
    setProjectTestApp('p1', APP);
    expect(getProjectTestApp('p1')).toEqual(APP);
    expect(getProjectTestApp('p2')).toBeNull();
    clearProjectTestApp('p1');
    expect(getProjectTestApp('p1')).toBeNull();
  });

  it("reads an app stored before agent runs could be deployed as the generator's", () => {
    localStorage.setItem('besser_test_app_p1', JSON.stringify({ name: APP.name, key: APP.key, url: APP.url }));
    expect(getProjectTestApp('p1')).toEqual({ ...APP, source: 'generator' });
  });

  it('keeps the panel width for the tab only', () => {
    expect(readAppPreviewWidth()).toBeNull();
    writeAppPreviewWidth(612.4);
    expect(readAppPreviewWidth()).toBe(612);
    expect(localStorage.length).toBe(0);
  });

  it('reads an unreadable or incomplete record as no app', () => {
    localStorage.setItem('besser_test_app_p1', '{not json');
    expect(getProjectTestApp('p1')).toBeNull();
    localStorage.setItem('besser_test_app_p1', JSON.stringify({ name: 'abc', url: 'https://x' }));
    expect(getProjectTestApp('p1')).toBeNull();
  });

  it('keeps the key out of the project export, the GitHub save envelope and the generation payload', () => {
    const project = createDefaultProject('Shop', '', 'me');
    ProjectStorageRepository.saveProject(project);
    setProjectTestApp(project.id, APP);
    const saved = ProjectStorageRepository.loadProject(project.id)!;

    for (const serialized of [
      JSON.stringify(saved),
      JSON.stringify(buildProjectExportEnvelope(saved)),
      JSON.stringify(buildProjectExportEnvelope(saved, undefined, { includePersonalization: false })),
      JSON.stringify(buildProjectPayloadForBackend(saved)),
    ]) {
      expect(serialized).not.toContain(APP.key);
      expect(serialized).not.toContain(APP.name);
    }
  });

  it('is forgotten when the project is deleted', () => {
    const project = createDefaultProject('Shop', '', 'me');
    ProjectStorageRepository.saveProject(project);
    setProjectTestApp(project.id, APP);
    ProjectStorageRepository.deleteProject(project.id);
    expect(getProjectTestApp(project.id)).toBeNull();
  });
});
