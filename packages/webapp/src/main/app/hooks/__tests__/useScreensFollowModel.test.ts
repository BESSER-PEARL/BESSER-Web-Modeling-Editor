/** The pages in the project follow a change of the class diagram, whoever made it and also when nobody opens them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import type { BesserProject } from '../../../shared/types/project';
import { ModifierFactory } from '../../../features/assistant/services/modifiers';
import { followModelInScreens } from '../../../features/editors/gui/followModelInProject';
import { checkGuiModel } from '../../../features/editors/gui/utils/checkGuiModel';
import { setProjectWithClasses, type AssociationSpec } from '../../../features/editors/gui/__tests__/projectWithClasses';

const WRITTEN: AssociationSpec[] = [[['Author', 'writer', '1'], ['Book', 'written', '0..*']], [['Author', 'editor', '1'], ['Book', 'edited', '0..*']]];
const table = {
  type: 'table',
  attributes: {
    'data-source': 'Book', filter: "genre = 'NOVEL' and writer.name = 'Ada'", 'sort-field': 'Book.title',
    columns: [
      { field: 'title', fieldId: 'Book.title', label: 'Title', columnType: 'field' },
      { field: 'writer', label: 'Writer', columnType: 'lookup', lookupEntity: 'Author', lookupField: 'name', lookupFieldId: 'Author.name' },
    ],
  },
};
const pages = () => ({ pages: [{ id: 'p', name: 'Books', frames: [{ component: { type: 'wrapper', components: [structuredClone(table)] } }] }], styles: [], assets: [], symbols: [] });

const current = () => ProjectStorageRepository.getCurrentProject()!;
const guiOf = (project = current(), index = 0) => project.diagrams.GUINoCodeDiagram[index].model as any;
const tableOf = (index = 0) => guiOf(current(), index).pages[0].frames[0].component.components[0].attributes;

/** Change the stored project as the editor does, and let the pages follow. */
function change(edit: (project: BesserProject) => void): void {
  const before = current();
  const after = structuredClone(before);
  edit(after);
  ProjectStorageRepository.saveProject(after);
  followModelInScreens(before, after);
}
const byAssistant = (...modifications: object[]) => change((project) => {
  const diagram = project.diagrams.ClassDiagram[0];
  modifications.forEach((one) => { diagram.model = ModifierFactory.getModifier('ClassDiagram').applyModification(diagram.model as any, one as any) as any; });
});

beforeEach(() => {
  setProjectWithClasses({
    Author: { attributes: [['name', 'str']] }, Book: { attributes: [['title', 'str'], ['genre', 'Genre']], extends: 'Work' }, Work: { abstract: true },
  }, WRITTEN, { Genre: ['NOVEL', 'POETRY'] });
  const project = current();
  project.diagrams.GUINoCodeDiagram[0].model = pages() as any;
  ProjectStorageRepository.saveProject(project);
});
afterEach(() => vi.restoreAllMocks());

describe('the changes of the assistant', () => {
  it('renames an attribute, an enumeration value and a class in an older project, which gains the names', () => {
    byAssistant(
      { action: 'modify_attribute', target: { className: 'Book', attributeName: 'title' }, changes: { name: 'heading' } },
      { action: 'modify_attribute', target: { className: 'Genre', attributeName: 'NOVEL' }, changes: { name: 'FICTION' } },
      { action: 'modify_attribute', target: { className: 'Author', attributeName: 'name' }, changes: { name: 'fullName' } },
      { action: 'modify_class', target: { className: 'Book' }, changes: { name: 'Volume' } },
    );
    expect(tableOf()).toMatchObject({
      filter: "genre = 'FICTION' and writer.fullName = 'Ada'",
      columns: [{ field: 'heading', label: 'Heading' }, { field: 'writer', lookupField: 'fullName' }],
    });
    expect(guiOf().modelNames.names).toMatchObject({ Book: 'Volume', 'Book.title': 'Volume.heading' });
    expect(checkGuiModel(guiOf())).toEqual([]);
  });

  it('leaves what it deleted, to be told', () => {
    byAssistant({ action: 'remove_element', target: { className: 'Book', attributeName: 'title' } });
    expect(tableOf().columns[0].field).toBe('title');
  });
});

it('keeps an attribute that moves to a parent, which gets another id', () => {
  change((project) => {
    const nodes = (project.diagrams.ClassDiagram[0].model as any).nodes;
    const [title] = nodes.find(({ id }: any) => id === 'Book').data.attributes.splice(0, 1);
    nodes.find(({ id }: any) => id === 'Work').data.attributes = [{ ...title, id: 'moved' }];
  });
  expect(tableOf()).toMatchObject({ 'sort-field': 'moved', columns: [{ field: 'title', fieldId: 'moved' }, {}] });
  expect(checkGuiModel(guiOf())).toEqual([]);
});

it('follows the class diagram the pages are of, not the other one of the project', () => {
  const project = current();
  const [first] = project.diagrams.ClassDiagram;
  project.diagrams.ClassDiagram.push({ ...structuredClone(first), id: 'cd2', title: 'Second' });
  project.diagrams.GUINoCodeDiagram.push({ ...project.diagrams.GUINoCodeDiagram[0], id: 'gui2', title: 'Second', references: { ClassDiagram: 'cd2' } as any });
  project.diagrams.GUINoCodeDiagram[0].references = { ClassDiagram: first.id } as any;
  ProjectStorageRepository.saveProject(project);
  change((changed) => { (changed.diagrams.ClassDiagram[1].model as any).edges[0].data.sourceRole = 'poet'; });
  expect(tableOf(0).columns[1].field).toBe('writer');
  expect(tableOf(1)).toMatchObject({ filter: "genre = 'NOVEL' and poet.name = 'Ada'", columns: [{}, { field: 'poet' }] });
});

describe('a second class diagram with classes of the same names', () => {
  /** The same classes with ids of their own, as a copy that was pasted has. */
  const copyOf = (diagram: any) => JSON.parse(JSON.stringify(diagram)
    .replace(/"(id|source|target)":"/g, '"$1":"copy-')) as BesserProject['diagrams']['ClassDiagram'][0];
  const addSecond = () => change((project) => {
    project.diagrams.ClassDiagram.push(copyOf(project.diagrams.ClassDiagram[0]));
    project.currentDiagramIndices.ClassDiagram = 1;
  });
  const renameInSecond = () => change((project) => {
    const { nodes } = project.diagrams.ClassDiagram[1].model as any;
    const book = nodes.find(({ id }: any) => id === 'copy-Book').data;
    book.name = 'Novel';
    book.attributes[0].name = 'heading';
  });

  it('leaves the pages of the first as they are when it is made, renamed and left', () => {
    followModelInScreens(undefined, current());
    const before = structuredClone(guiOf());
    addSecond();
    renameInSecond();
    change((project) => { project.currentDiagramIndices.ClassDiagram = 0; });
    expect(guiOf()).toEqual(before);
    expect(current().diagrams.GUINoCodeDiagram[0].references).toEqual({ ClassDiagram: 'cd1' });
    // Its own class diagram still leads
    change((project) => { (project.diagrams.ClassDiagram[0].model as any).nodes.find(({ id }: any) => id === 'Book').data.attributes[0].name = 'caption'; });
    expect(tableOf().columns[0].field).toBe('caption');
  });

  it('leaves them also in a project that was saved with the second one open', () => {
    const project = current();
    project.diagrams.ClassDiagram.push(copyOf(project.diagrams.ClassDiagram[0]));
    project.currentDiagramIndices.ClassDiagram = 1;
    ProjectStorageRepository.saveProject(project);
    const before = structuredClone(guiOf());
    followModelInScreens(undefined, current());
    renameInSecond();
    expect(guiOf()).toEqual(before);
  });

  it('gives no reference to pages without a class', () => {
    change((project) => { (guiOf(project).pages[0].frames[0].component.components = [{ type: 'text', content: 'Welcome' }]); });
    addSecond();
    expect(current().diagrams.GUINoCodeDiagram[0].references).toBeUndefined();
  });

  it('is followed once the user chooses it', () => {
    addSecond();
    change((project) => { project.diagrams.GUINoCodeDiagram[0].references = { ClassDiagram: 'copy-cd1' }; });
    expect(tableOf()['data-source']).toBe('copy-Book');
  });
});

it('writes nothing when the names of the class diagram stay, or when an older project is only opened', () => {
  const save = vi.spyOn(ProjectStorageRepository, 'saveProject');
  const before = current();
  const moved = structuredClone(before);
  (moved.diagrams.ClassDiagram[0].model as any).nodes[0].position.x = 99;
  followModelInScreens(before, moved);
  followModelInScreens(undefined, before);
  followModelInScreens(before, structuredClone(before));
  expect(save).not.toHaveBeenCalled();
});

it('catches up when a project is opened whose class diagram was changed elsewhere', () => {
  change((project) => { (project.diagrams.ClassDiagram[0].model as any).edges[1].data.sourceRole = 'reviser'; });
  expect(tableOf().columns[1].field).toBe('writer');
  const project = current();
  (project.diagrams.ClassDiagram[0].model as any).edges[0].data.sourceRole = 'poet';
  ProjectStorageRepository.saveProject(project);
  followModelInScreens(undefined, project);
  expect(tableOf().columns[1]).toMatchObject({ field: 'poet', label: 'Poet' });
});

it('tells the open pages of a rename that another tab has already put in the stored ones', () => {
  const before = current();
  const after = structuredClone(before);
  (after.diagrams.ClassDiagram[0].model as any).edges[0].data.sourceRole = 'poet';
  ProjectStorageRepository.saveProject(after);
  followModelInScreens(before, after);
  const told = vi.fn();
  window.addEventListener('wme:class-diagram-changed', told);
  followModelInScreens(before, current());
  window.removeEventListener('wme:class-diagram-changed', told);
  expect(told).toHaveBeenCalledTimes(1);
});
