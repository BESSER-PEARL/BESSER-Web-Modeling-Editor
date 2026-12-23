import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openTemplateAsProject } from '../openTemplateAsProject';
import { findTemplateType, templateId } from '../templateIds';
import { SoftwarePatternType } from '../create-diagram-from-template-modal/software-pattern/software-pattern-types';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, diagramHasContent, getActiveDiagram, type BesserProject } from '../../../shared/types/project';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn(), info: vi.fn() } }));

const open = async (type: SoftwarePatternType): Promise<BesserProject> => {
  const loadProject = vi.fn(async (_id: string) => undefined);
  await openTemplateAsProject(type, loadProject);
  return ProjectStorageRepository.loadProject(loadProject.mock.calls[0][0])!;
};

beforeEach(() => localStorage.clear());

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
      expect(project.name).toBe(type.trim());
      expect(diagramHasContent(getActiveDiagram(project, project.currentDiagramType)!)).toBe(true);
    },
  );

  it('never overwrites a project, even one of the same name', async () => {
    const mine = createDefaultProject('Library (Full Stack)', 'mine', '');
    ProjectStorageRepository.saveProject(mine);
    const opened = await open(SoftwarePatternType.LIBRARY_FULL_STACK);
    expect(opened.id).not.toBe(mine.id);
    expect(opened.name).toBe('Library (Full Stack) (2)');
    expect(ProjectStorageRepository.loadProject(mine.id)).toEqual(mine);
  });
});
