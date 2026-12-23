/** Which diagram an imported B-UML file updates, and what the user is told about it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ warn: vi.fn(), info: vi.fn() }));
vi.mock('react-toastify', () => ({ toast }));

import { findDiagramToUpdate, reportLayoutAdoption } from '../bumlReimport';
import { bumlExportFilename } from '../../export/useExportBuml';
import { createDefaultProject, type ProjectDiagram, type SupportedDiagramType } from '../../../shared/types/project';

const diagram = (title: string, type = 'ClassDiagram', nodes: unknown[] = [{ id: 'n1' }]): ProjectDiagram =>
  ({ id: `id-${title}`, title, lastUpdate: 'x', model: { version: '4.0.0', type, nodes, edges: [] } }) as unknown as ProjectDiagram;

const projectWith = (type: SupportedDiagramType, ...diagrams: ProjectDiagram[]) => {
  const project = createDefaultProject('Acme', '', '');
  project.diagrams[type] = diagrams;
  return project;
};

describe('findDiagramToUpdate', () => {
  it.each(['Library System', 'a/b: c?', 'Bibliothèque', 'Order (2)'])('finds "%s" by the name of its own export', (title) => {
    const project = projectWith('ClassDiagram', diagram('Other'), diagram(title));
    const file = bumlExportFilename(title, 'ClassDiagram', null).replace(/\.py$/, '');
    expect(findDiagramToUpdate(project, 'ClassDiagram', file)?.title).toBe(title);
    expect(findDiagramToUpdate(project, 'ClassDiagram', file.normalize('NFD'))?.title).toBe(title);
  });

  it.each(['library (1)', 'library(12)', 'Library'])('finds "Library" by the file name %s', (file) => {
    expect(findDiagramToUpdate(projectWith('ClassDiagram', diagram('Library')), 'ClassDiagram', file)?.title).toBe('Library');
  });

  it('prefers the exact name to the one of a second download', () => {
    const project = projectWith('ClassDiagram', diagram('Order'), diagram('Order (2)'));
    expect(findDiagramToUpdate(project, 'ClassDiagram', 'order_(2)')?.title).toBe('Order (2)');
  });

  it.each<[SupportedDiagramType]>([['ClassDiagram'], ['AgentDiagram'], ['StateMachineDiagram']])('matches a %s', (type) => {
    expect(findDiagramToUpdate(projectWith(type, diagram('Shop', type)), type, 'shop')?.title).toBe('Shop');
  });

  it.each<[SupportedDiagramType, string]>([
    ['ComponentDiagram', 'ComponentDiagram'],
    ['DeploymentDiagram', 'DeploymentDiagram'],
    ['BPMN', 'BPMNDiagram'],
    ['ObjectDiagram', 'ObjectDiagram'],
    ['NNDiagram', 'NNDiagram'],
  ])('never matches a %s: the backend does not keep its layout', (type, modelType) => {
    expect(findDiagramToUpdate(projectWith(type, diagram('Shop', modelType)), type, 'shop')).toBeUndefined();
  });

  it.each([
    ['another name', [diagram('Library')]],
    ['two diagrams of that name', [diagram('Shop'), diagram('shop')]],
    ['an empty diagram', [diagram('Shop', 'ClassDiagram', [])]],
    ['no diagram', []],
  ])('matches nothing with %s', (_case, diagrams) => {
    expect(findDiagramToUpdate(projectWith('ClassDiagram', ...diagrams), 'ClassDiagram', 'shop')).toBeUndefined();
  });

  it('does not match a diagram of another type', () => {
    const project = projectWith('AgentDiagram', diagram('Shop', 'AgentDiagram'));
    expect(findDiagramToUpdate(project, 'ClassDiagram', 'shop')).toBeUndefined();
  });
});

describe('reportLayoutAdoption', () => {
  beforeEach(() => {
    toast.warn.mockReset();
    toast.info.mockReset();
  });

  const adopted = { code: 'layout-adopted', message: 'x', matched: 3, edgesKept: 2, edgesRerouted: 0, edgesAdded: 1 };
  const element = (code: string, name: string) => ({ code, message: 'x', elementId: 'e', type: 'class', name });

  it('tells in one toast what was kept, renamed, added and is not in the file', () => {
    reportLayoutAdoption(
      [
        adopted,
        { ...element('element-renamed', 'Volume'), from: 'Book' },
        element('element-added', 'Author'),
        element('element-added', ''),
        element('element-not-in-import', 'Shelf'),
      ],
      'Library',
    );

    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.warn.mock.calls.map(([text]) => text.split('\n'))).toEqual([
      [
        'Elements of "Library" kept in place: 3',
        '• Renamed (1): Book → Volume',
        '• Added (2): Author, (unnamed)',
        '• New connections: 1',
        '• Not in the file, so removed (1): Shelf',
      ],
    ]);
  });

  it('is a plain notice when nothing was removed', () => {
    reportLayoutAdoption([{ ...adopted, edgesAdded: 0 }], 'Library');
    expect(toast.warn).not.toHaveBeenCalled();
    expect(toast.info.mock.calls.map(([text]) => text)).toEqual(['Elements of "Library" kept in place: 3']);
  });

  it('counts the names that do not fit', () => {
    reportLayoutAdoption([adopted, ...Array.from({ length: 10 }, (_, i) => element('element-added', `C${i}`))], 'Library');
    expect(toast.info.mock.calls[0][0]).toContain('• Added (10): C0, C1, C2, C3, C4, C5, C6, C7 …and 2 more');
  });

  it("shows the backend's reason when it could not keep the layout", () => {
    const reason = 'The diagram is imported with a new layout: the existing diagram is not valid.';
    reportLayoutAdoption([{ code: 'layout-not-adopted', message: reason }], 'Library');
    expect(toast.warn.mock.calls.map(([text]) => text)).toEqual([reason]);
  });

  it.each([null, undefined, []])('shows nothing for %j', (warnings) => {
    reportLayoutAdoption(warnings, 'Library');
    expect(toast.warn).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });
});
