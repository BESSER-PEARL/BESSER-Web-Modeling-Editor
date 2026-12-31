import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { buildDefaultScreens } from '../defaultScreens';
import { NO_NAMING, type ScreenNaming } from '../screenNames';
import { guiTraceRecorderOf } from '../guiTraceRecording';
import { headlessEditor, setShop } from './screens';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import type { BesserProject } from '../../../../shared/types/project';
import { flushTraceSaves, loadProjectTrace, recordClassDiagramUpdate, setGuiBaseline, setTraceStorage } from '../../../../shared/traceability/traceStore';
import { memoryTraceStorage } from '../../../../shared/traceability/traceDatabase';
import { indexTrace, isDeleted, outOfDate } from '../../../../shared/traceability/traceQueries';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn(), success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const CUSTOM: ScreenNaming = { ...NO_NAMING, custom: { Customer: 'Your details' } };

describe('regenerating the GUI after a class was renamed', () => {
  let editor: Editor;
  let project: BesserProject;
  beforeEach(() => setTraceStorage(memoryTraceStorage()));

  /** One run of the GUI generator, as the editor makes it: the pages replaced, recorded when the run ends. */
  const regenerate = async (naming: ScreenNaming, all = true) => {
    const recorder = guiTraceRecorderOf(editor, () => project);
    recorder.beginDerivation({ all });
    await buildDefaultScreens(editor, 'Shop', undefined, naming);
    recorder.endDerivation();
    await flushTraceSaves();
  };
  const outOfDateLinks = async () => {
    const trace = await loadProjectTrace(project.id);
    const index = indexTrace(trace);
    const nameOf = (id: string) => trace.artifacts.find((a) => a.id === id)?.name;
    return trace.traceLinks
      .filter((link) => !isDeleted(index, link.targetId) && outOfDate(index, link).length > 0)
      .map((link) => `${nameOf(link.sourceId)} -> ${nameOf(link.targetId)}`);
  };

  beforeEach(async () => {
    setShop();
    project = { ...ProjectStorageRepository.getCurrentProject()!, settings: { traceabilityEnabled: true } } as BesserProject;
    const classes = project.diagrams.ClassDiagram[0];
    project.diagrams.GUINoCodeDiagram = [{ id: 'gui', title: 'Shop GUI', model: {}, references: { ClassDiagram: classes.id } }] as never;
    recordClassDiagramUpdate(project, classes, undefined, classes.model, 'user');
    await flushTraceSaves();
    editor = headlessEditor();
    setGuiBaseline('gui', editor.getProjectData());
    await regenerate(CUSTOM);
    // The class is renamed some time after the GUI was made
    await new Promise((resolve) => setTimeout(resolve, 5));
    const renamed = JSON.parse(JSON.stringify(classes.model));
    renamed.nodes.find((node: { id: string }) => node.id === 'Customer').data.name = 'Client';
    recordClassDiagramUpdate(project, classes, classes.model, renamed, 'user');
    await flushTraceSaves();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await outOfDateLinks()).toContain('Client -> Your details');
  });

  it('leaves no link out of date when the GUI is replaced, though the pages are rebuilt as they were', async () => {
    await regenerate(CUSTOM);
    expect(await outOfDateLinks()).toEqual([]);
  });

  it('leaves the links of pages that were only added to as they were: those are not derived again', async () => {
    await regenerate(CUSTOM, false);
    expect(await outOfDateLinks()).toContain('Client -> Your details');
  });
});
