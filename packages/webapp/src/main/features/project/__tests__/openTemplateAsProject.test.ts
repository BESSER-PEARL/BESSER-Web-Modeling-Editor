import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { toast } from 'react-toastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openTemplateAsProject } from '../openTemplateAsProject';
import { reportTemplateError } from '../reportTemplateError';
import { findTemplateType, templateId } from '../templateIds';
import { SoftwarePatternType } from '../create-diagram-from-template-modal/software-pattern/software-pattern-types';
import { TemplateFactory } from '../create-diagram-from-template-modal/template-factory';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, diagramHasContent, getActiveDiagram, type BesserProject } from '../../../shared/types/project';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn(), info: vi.fn(), error: vi.fn() } }));

/** An example with an app is a project of the app's name. */
const APP_NAMES: Partial<Record<SoftwarePatternType, string>> = {
  [SoftwarePatternType.LIBRARY_FULL_STACK]: 'Library',
  [SoftwarePatternType.MUSEUM_AGENT_GUI]: 'Luxembourg Museum',
};

const open = async (type: SoftwarePatternType): Promise<BesserProject> => {
  const loadProject = vi.fn(async (_id: string) => undefined);
  await openTemplateAsProject(type, loadProject);
  return ProjectStorageRepository.loadProject(loadProject.mock.calls[0][0])!;
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('template ids', () => {
  it('are one per template, and stay what published links use', () => {
    const types = Object.values(SoftwarePatternType);
    expect(new Set(types.map(templateId)).size).toBe(types.length);
    for (const type of types) expect(findTemplateType(templateId(type))).toBe(type);
    expect(['library-full-stack', 'museum-agent-and-gui', 'multi-agent-bug-fixing', 'nexacrm'].map(findTemplateType)).toEqual([
      SoftwarePatternType.LIBRARY_FULL_STACK,
      SoftwarePatternType.MUSEUM_AGENT_GUI,
      SoftwarePatternType.MULTI_AGENT_BUG_FIXING,
      SoftwarePatternType.NEXACRM,
    ]);
  });

  it('are all listed in the user guide, with their group', () => {
    const guide = readFileSync(resolve(__dirname, '../../../../../../../docs/source/user-guide/projects.rst'), 'utf8');
    const rows = guide.split('Linking to an example\n~~~')[1].split('Creating a New Project\n---')[0].split('   * - ').slice(2);
    const listed = rows.map((row) => [row.split('\n')[0], [...row.matchAll(/``([^`]+)``/g)].map(([, id]) => id).sort()]);
    const groups = new Map<string, string[]>();
    for (const type of Object.values(SoftwarePatternType)) {
      const group = TemplateFactory.createSoftwarePattern(type).softwarePatternCategory;
      groups.set(group, [...(groups.get(group) ?? []), templateId(type)].sort());
    }
    expect(Object.fromEntries(listed)).toEqual(Object.fromEntries(groups));
  });

  it('find nothing for an id no template has', () => {
    expect(findTemplateType('')).toBeUndefined();
    expect(findTemplateType('no-such-example')).toBeUndefined();
  });
});

describe('opening a template as a project', () => {
  it.each(Object.values(SoftwarePatternType).filter((type) => type !== SoftwarePatternType.QUANTUM_EMPTY))(
    'opens %s on a diagram with content',
    async (type) => {
      const project = await open(type);
      expect(project.name).toBe(APP_NAMES[type] ?? type.trim());
      expect(diagramHasContent(getActiveDiagram(project, project.currentDiagramType)!)).toBe(true);
    },
  );

  it('never overwrites a project, even one of the same name', async () => {
    const mine = createDefaultProject('Library', 'mine', '');
    ProjectStorageRepository.saveProject(mine);
    const opened = await open(SoftwarePatternType.LIBRARY_FULL_STACK);
    expect(opened.id).not.toBe(mine.id);
    expect(opened.name).toBe('Library (2)');
    expect(ProjectStorageRepository.loadProject(mine.id)).toEqual(mine);
    // The number shows in the generated app's browser tab, so in its header too.
    const headers = JSON.stringify(opened.diagrams.GUINoCodeDiagram[0].model).match(/"appName":"[^"]*"/g);
    expect(headers).toEqual(Array(3).fill('"appName":"Library (2)"'));
  });

  it('has one message on screen when the browser storage is full: the one about the storage', async () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await open(SoftwarePatternType.LIBRARY_FULL_STACK).catch(reportTemplateError); // as the first screen and a link do
    const [[first, options], ...others] = vi.mocked(toast.error).mock.calls;
    expect(first).toMatch(/^Browser storage is full/);
    // A toast whose id is on screen already is not shown.
    expect(options?.toastId).toBeTruthy();
    for (const [, other] of others) expect(other?.toastId).toBe(options?.toastId);
  });
});
