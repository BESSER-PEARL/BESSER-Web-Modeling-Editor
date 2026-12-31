import { beforeEach, describe, expect, it } from 'vitest';
import { diffGuiModel, guiBindings, guiElementIds, isTracedComponent, PAGE_NAMED_RULE, pageSources } from '../guiModelDiff';
import type { GuiComponentLike, GuiModelLike } from '../guiModelDiff';
import { diffClassModel } from '../classModelDiff';
import type { ClassModelLike } from '../classModelDiff';
import { assoc, attr, classModel, cls, method } from './classModelFixtures';
import { GUI_BINDING_RULE, GUI_GENERATOR_NAME, recordElementChanges } from '../traceRecorder';
import { indexTrace, isDeleted, outOfDate } from '../traceQueries';
import { flushTraceSaves, loadProjectTrace, recordGuiDiagramUpdate, setTraceStorage } from '../traceStore';
import { memoryTraceStorage } from '../traceDatabase';
import { emptyTraceFile, isModelArtifact } from '../../types/traceability';
import type { TraceFile } from '../../types/traceability';
import type { BesserProject } from '../../types/project';

/** A library class diagram, as the editor stores it. */
const LIBRARY: ClassModelLike = classModel(
  [
    cls('book', 'Book'),
    attr('title', 'book', 'title'),
    attr('pages', 'book', 'pages'),
    method('borrow', 'book', 'borrow'),
    cls('author', 'Author'),
    attr('authorName', 'author', 'name'),
  ],
  [assoc('writtenBy', 'book', 'author', { sourceRole: 'books', targetRole: 'author' })],
);

const page = (id: string, name: string, components: GuiComponentLike[]) => ({
  id, name, frames: [{ component: { type: 'wrapper', components } }],
});
const table = (id: string, extra: Record<string, unknown> = {}): GuiComponentLike => ({
  type: 'table',
  attributes: {
    id, 'data-source': 'book',
    // Stored as JSON text, as the table registrar may write it.
    columns: JSON.stringify([{ field: 'title', columnType: 'field' }, { field: 'author', columnType: 'lookup', lookupEntity: 'author' }]),
    ...extra,
  },
});
const BUTTON: GuiComponentLike = {
  type: 'action-button', attributes: { id: 'b1', 'button-label': 'Borrow', 'method-class': 'book', method: 'borrow' },
};
const GUI: GuiModelLike = {
  pages: [page('p1', 'Book', [
    { tagName: 'h1', type: 'text', attributes: { id: 'h1' } }, // not traced: text
    { type: 'line-chart', attributes: { 'data-source': 'book' } }, // not traced: no persistent id
    { tagName: 'main', components: [table('t1'), BUTTON] }, // a layout container is skipped, its content is not
  ])],
};

describe('the GUI diff', () => {
  it('traces the components that show records, bound to their class', () => {
    const gui = { pages: [page('p1', 'Book', ['record-details', 'card-list'].map((type) => ({ type, attributes: { id: type, 'data-source': 'book' } })))] };
    expect(diffGuiModel(undefined, gui, LIBRARY).slice(1).map((c) => c.elementType)).toEqual(['RecordDetails', 'DataList']);
  });

  it('traces a sign-in box', () => {
    const gui = { pages: [page('p1', 'Start', [{ type: 'login', attributes: { id: 'l1', 'data-providers': 'google' } }])] };
    expect(diffGuiModel({ pages: [page('p1', 'Start', [])] }, gui)).toMatchObject([
      { kind: 'CREATED', elementType: 'LoginComponent', elementId: 'l1', parentElementId: 'p1' },
    ]);
  });

  it('traces pages and the components with a persistent id that show, edit or act on data', () => {
    const changes = diffGuiModel(undefined, GUI, LIBRARY);
    expect(changes.map((c) => [c.kind, c.elementType, c.name, c.parentElementId])).toEqual([
      ['CREATED', 'Screen', 'Book', null],
      ['CREATED', 'Table', 'Table of Book', 'p1'],
      ['CREATED', 'Button', 'Borrow', 'p1'],
      // A table's columns are its parts, known by what they show.
      ['CREATED', 'FieldColumn', 'title', 't1'],
      ['CREATED', 'LookupColumn', 'author', 't1'],
    ]);
    expect(changes.find((c) => c.elementType === 'LookupColumn')?.elementId).toBe('t1#lookup:author');
    expect(isTracedComponent({ type: 'gui-input-email' })).toBe(true);
    expect(isTracedComponent({ type: 'text' })).toBe(false);
  });

  it('reports a new binding as a change of what the element is bound to, by name', () => {
    const before: GuiModelLike = { pages: [page('p1', 'Book', [table('t1')])] };
    const rebound: GuiModelLike = { pages: [page('p1', 'Book', [table('t1', { 'data-source': 'author' })])] };
    const change = diffGuiModel(before, rebound, LIBRARY).find((c) => c.elementId === 't1');
    expect(change).toMatchObject({ kind: 'UPDATED', feature: 'bindings', oldValue: 'Book', newValue: 'Author' });
  });

  it('reports a column replaced by another as one deleted and one created', () => {
    const before: GuiModelLike = { pages: [page('p1', 'Book', [table('t1')])] };
    const after: GuiModelLike = { pages: [page('p1', 'Book', [table('t1', { columns: [{ field: 'pages', columnType: 'field', label: 'Pages' }] })])] };
    expect(diffGuiModel(before, after, LIBRARY).map((c) => [c.kind, c.elementType, c.name])).toEqual([
      ['CREATED', 'FieldColumn', 'Pages'], ['DELETED', 'LookupColumn', 'author'], ['DELETED', 'FieldColumn', 'title'],
    ]);
  });

  it('resolves bindings by id, and attributes and methods by name within their class', () => {
    const bindings = guiBindings(GUI, LIBRARY);
    expect(bindings.get('t1')?.map((b) => b.elementId)).toEqual(['book']);
    expect(bindings.get('t1#field:title')?.map((b) => b.elementId)).toEqual(['title']);
    // A lookup column follows the association end its field names.
    expect(bindings.get('t1#lookup:author')?.map((b) => [b.elementType, b.elementId])).toEqual([['BinaryAssociation', 'writtenBy']]);
    expect(bindings.get('b1')?.map((b) => b.elementId)).toEqual(['book', 'borrow']);
    const byName = guiBindings({ pages: [page('p1', 'Book', [{ type: 'bar-chart', attributes: { id: 'c1', 'data-source': 'Book', 'data-field': 'pages' } }])] }, LIBRARY);
    expect(byName.get('c1')?.map((b) => [b.elementId, b.parent?.name])).toEqual([['book', undefined], ['pages', 'Book']]);
    expect(bindings.has('p1')).toBe(false); // a page binds to nothing itself
  });

  it('resolves a lookup column without a role by the class it leads to, and the attribute it displays', () => {
    const lookup = (column: Record<string, unknown>) =>
      guiBindings({ pages: [page('p1', 'Book', [table('t1', { columns: [{ columnType: 'lookup', ...column }] })])] }, LIBRARY);
    const unnamed = lookup({ field: 'Author', lookupEntity: 'author', lookupField: 'name' });
    expect(unnamed.get('t1#lookup:Author')?.map((b) => b.name)).toEqual(['Book – Author', 'name']);
    // An end the class diagram does not have still shows its class.
    const missing = guiBindings({ pages: [page('p1', 'Book', [table('t1', { 'data-source': 'author', columns: [{ columnType: 'lookup', field: 'x', lookupEntity: 'author' }] })])] }, LIBRARY);
    expect(missing.get('t1#lookup:x')?.map((b) => b.name)).toEqual(['Author']);
  });

  it('derives each page from the classes its components show, not from what a column looks up', () => {
    expect(pageSources(GUI, LIBRARY).get('p1')?.map((b) => b.elementId)).toEqual(['book']);
  });
});

const ctx = {
  diagramId: 'gui', diagramTitle: 'Library GUI', modelType: 'GUIModel', actorName: 'Ada', source: 'user' as const,
  now: '2026-11-11T10:00:00.000Z',
  bindings: guiBindings(GUI, LIBRARY),
  boundModel: { id: 'cd', title: 'Library', modelType: 'DomainModel' },
};
/** A run of the GUI generator, which also derives each page from the classes it shows (as the store records it). */
const derivedCtx = { ...ctx, generatorName: GUI_GENERATOR_NAME, bindings: new Map([...ctx.bindings, ...pageSources(GUI, LIBRARY)]) };
const nameOf = (trace: TraceFile, artifactId: string) => trace.artifacts.find((a) => a.id === artifactId)?.name;
const linksOf = (trace: TraceFile) =>
  trace.traceLinks.map((l) => [nameOf(trace, l.sourceId), nameOf(trace, l.targetId), l.evidence[0].type === 'RuleEvidence' && l.evidence[0].rule]);

describe('recording GUI edits', () => {
  it('records the edits as a session on the GUI model, each element linked from what it is bound to', () => {
    const trace = emptyTraceFile('p');
    recordElementChanges(trace, diffGuiModel(undefined, GUI, LIBRARY), ctx);
    const gui = trace.artifacts.find((a) => isModelArtifact(a) && a.elementId === 'gui');
    expect(gui).toMatchObject({ elementType: 'GUIModel', name: 'Library GUI' });
    expect(linksOf(trace)).toEqual([
      ['Book', 'Table of Book', GUI_BINDING_RULE], ['Book', 'Borrow', GUI_BINDING_RULE], ['borrow', 'Borrow', GUI_BINDING_RULE],
      // Each column from what it shows: an attribute, the association a lookup follows.
      ['title', 'title', GUI_BINDING_RULE], ['Book – Author', 'author', GUI_BINDING_RULE],
    ]);
    const [session] = trace.operations;
    expect(session.type).toBe('ModelingSession');
    expect(session.reads.map((id) => nameOf(trace, id))).toEqual(['Book', 'borrow', 'title', 'Book – Author']);
    // The bound elements are filed under the class diagram, an attribute under its class.
    const title = trace.artifacts.find((a) => isModelArtifact(a) && a.elementId === 'title')!;
    expect(nameOf(trace, (title as { parentId: string }).parentId)).toBe('Book');
  });

  it('records an auto-generated GUI as one session of the GUI generator, each page linked from its class', () => {
    const trace = emptyTraceFile('p');
    const old: GuiModelLike = { pages: [page('home', 'Home', [])] };
    recordElementChanges(trace, diffGuiModel(old, GUI, LIBRARY), derivedCtx);
    // What the generator replaced and what it made are one run.
    expect(trace.operations).toHaveLength(1);
    const [run] = trace.operations;
    expect(run.type).toBe('ModelingSession');
    expect(run.type === 'ModelingSession' && run.changes.map((c) => [c.kind, nameOf(trace, c.artifactId)])).toEqual([
      ['CREATED', 'Book'], ['CREATED', 'Table of Book'], ['CREATED', 'Borrow'], ['CREATED', 'title'], ['CREATED', 'author'],
      ['DELETED', 'Home'],
    ]);
    expect(run.toolCalls).toHaveLength(1);
    const generator = trace.tools.find((t) => t.id === run.toolCalls[0].toolId);
    expect(generator).toMatchObject({ type: 'ModelGenerator', name: GUI_GENERATOR_NAME });
    expect(linksOf(trace)).toContainEqual(['Book', 'Book', GUI_BINDING_RULE]); // class Book -> page Book
    expect(trace.traceLinks.every((l) => l.operationId === run.id)).toBe(true);
  });

  it('keeps the links of a generator run current until the GUI is edited after it, in a session of its own', () => {
    const trace = emptyTraceFile('p');
    recordElementChanges(trace, diffGuiModel(undefined, GUI, LIBRARY), derivedCtx);
    expect(trace.traceLinks.every((l) => outOfDate(indexTrace(trace), l).length === 0)).toBe(true);

    const edited: GuiModelLike = { pages: [page('p1', 'Book', [table('t1', { 'chart-title': 'Books' }), BUTTON])] };
    recordElementChanges(trace, diffGuiModel(GUI, edited, LIBRARY), { ...ctx, now: '2026-11-11T10:01:00.000Z' });
    expect(trace.operations).toHaveLength(2); // the edit is not part of the run
    const index = indexTrace(trace);
    const stale = trace.traceLinks.filter((l) => outOfDate(index, l).includes('TARGET_CHANGED'));
    // The table's link, and its page's: a page changes with what it holds. Its columns did not change.
    expect(stale.map((l) => nameOf(trace, l.targetId))).toEqual(['Book', 'Books']);
  });

  it('makes the links again when the generator runs again', () => {
    const trace = emptyTraceFile('p');
    const derive = (previous: GuiModelLike | undefined, next: GuiModelLike, now: string) =>
      recordElementChanges(trace, diffGuiModel(previous, next, LIBRARY), { ...derivedCtx, now });
    derive(undefined, GUI, '2026-11-11T10:00:00.000Z');
    const edited: GuiModelLike = { pages: [page('p1', 'Book', [table('t1', { 'data-source': '' })])] };
    recordElementChanges(trace, diffGuiModel(GUI, edited, LIBRARY), { ...ctx, now: '2026-11-11T10:01:00.000Z' });
    derive(edited, GUI, '2026-11-11T10:02:00.000Z');
    const index = indexTrace(trace);
    const run = trace.operations[2];
    const tableLinks = trace.traceLinks.filter((l) => nameOf(trace, l.targetId) === 'Table of Book');
    expect(tableLinks.length).toBeGreaterThan(0);
    expect(tableLinks.every((l) => l.operationId === run.id && outOfDate(index, l).length === 0)).toBe(true);
  });
});

describe('incremental updates by the GUI generator', () => {
  const derive = (trace: TraceFile, previous: GuiModelLike | undefined, next: GuiModelLike, classes: ClassModelLike, now: string) =>
    recordElementChanges(trace, diffGuiModel(previous, next, classes), {
      ...ctx, now, generatorName: GUI_GENERATOR_NAME,
      bindings: new Map([...guiBindings(next, classes), ...pageSources(next, classes)]),
    });
  /** The user edits the class diagram (a session on it, with no bindings). */
  const editClasses = (trace: TraceFile, before: ClassModelLike, after: ClassModelLike, now: string) =>
    recordElementChanges(trace, diffClassModel(before, after), {
      ...ctx, modelType: 'DomainModel', diagramId: 'cd', diagramTitle: 'Library', now, bindings: undefined, boundModel: undefined,
    });
  const withColumns = (columns: Array<Record<string, unknown>>): GuiModelLike => ({ pages: [page('p1', 'Book', [table('t1', { columns })])] });
  const TITLE = { field: 'title', columnType: 'field' };
  const ISBN = { field: 'isbn', columnType: 'field' };
  /** "source->target" of every link that is out of date. */
  const staleLinks = (trace: TraceFile) => {
    const index = indexTrace(trace);
    return trace.traceLinks.filter((l) => outOfDate(index, l).length > 0).map((l) => `${nameOf(trace, l.sourceId)}->${nameOf(trace, l.targetId)}`);
  };
  const LIBRARY_ISBN = classModel(
    [cls('book', 'Book'), attr('title', 'book', 'title'), attr('pages', 'book', 'pages'), attr('isbn', 'book', 'isbn'), method('borrow', 'book', 'borrow'),
      cls('author', 'Author'), attr('authorName', 'author', 'name')],
    [assoc('writtenBy', 'book', 'author', { sourceRole: 'books', targetRole: 'author' })],
  );
  const T = (minute: number) => `2026-11-11T10:0${minute}:00.000Z`;

  it('flags the page while the GUI is not regenerated after a class change', () => {
    const trace = emptyTraceFile('p');
    derive(trace, undefined, withColumns([TITLE]), LIBRARY, T(0));
    expect(staleLinks(trace)).toEqual([]);
    editClasses(trace, LIBRARY, LIBRARY_ISBN, T(1));
    expect(staleLinks(trace)).toContain('Book->Book');
  });

  it('clears the class-to-page link once the generator updates the page with the new column', () => {
    const trace = emptyTraceFile('p');
    const first = withColumns([TITLE]);
    derive(trace, undefined, first, LIBRARY, T(0));
    editClasses(trace, LIBRARY, LIBRARY_ISBN, T(1));
    derive(trace, first, withColumns([TITLE, ISBN]), LIBRARY_ISBN, T(2));
    expect(staleLinks(trace)).toEqual([]);
    // Only the new column is a new link; title's link was not remade.
    const titleLink = trace.traceLinks.find((l) => nameOf(trace, l.sourceId) === 'title' && nameOf(trace, l.targetId) === 'title')!;
    const pagesLink = trace.traceLinks.find((l) => nameOf(trace, l.sourceId) === 'isbn' && nameOf(trace, l.targetId) === 'isbn')!;
    expect(titleLink.timestamp).toBe(T(0));
    expect(pagesLink.timestamp).toBe(T(2));
  });

  it('keeps flagging what the update did not touch', () => {
    const trace = emptyTraceFile('p');
    const first = withColumns([TITLE]);
    derive(trace, undefined, first, LIBRARY, T(0));
    // The class changes where the page has no column for it; the generator leaves the GUI as it was.
    editClasses(trace, LIBRARY, LIBRARY_ISBN, T(1));
    derive(trace, first, first, LIBRARY_ISBN, T(2));
    expect(staleLinks(trace)).toContain('Book->Book');
  });

  it('confirms what a run that derives everything again rebuilt as it was, once its class was edited', () => {
    const trace = emptyTraceFile('p');
    const first = withColumns([TITLE]);
    derive(trace, undefined, first, LIBRARY, T(0));
    editClasses(trace, LIBRARY, LIBRARY_ISBN, T(1));
    // The GUI comes out the same: nothing changed in it, but the run derived it from the class as it is now
    const next = (rederivesAll: boolean) => recordElementChanges(trace, diffGuiModel(first, first, LIBRARY_ISBN), {
      ...ctx, now: T(2), generatorName: GUI_GENERATOR_NAME, rederivesAll,
      bindings: new Map([...guiBindings(first, LIBRARY_ISBN), ...pageSources(first, LIBRARY_ISBN)]),
    });
    next(false);
    expect(staleLinks(trace)).toContain('Book->Book');
    next(true);
    expect(staleLinks(trace)).toEqual([]);
    // Once nothing is out of date the run records nothing more
    const sessions = trace.operations.length;
    next(true);
    expect(trace.operations).toHaveLength(sessions);
  });

  it('records as deleted what a run that derives everything again no longer finds, though its removal went unseen', () => {
    const trace = emptyTraceFile('p');
    const both: GuiModelLike = { pages: [page('p1', 'Book', [table('t1'), table('t2')])] };
    const one: GuiModelLike = { pages: [page('p1', 'Book', [table('t1')])] };
    derive(trace, undefined, both, LIBRARY, T(0));
    editClasses(trace, LIBRARY, LIBRARY_ISBN, T(1));
    // The recorder's last version already lacked t2 (it was removed while the trace was not following), so the diff is empty
    const run = (presentElementIds?: Set<string>) => recordElementChanges(trace, diffGuiModel(one, one, LIBRARY_ISBN), {
      ...ctx, now: T(2), generatorName: GUI_GENERATOR_NAME, rederivesAll: true, presentElementIds,
      bindings: new Map([...guiBindings(one, LIBRARY_ISBN), ...pageSources(one, LIBRARY_ISBN)]),
    });
    const t2 = () => trace.artifacts.find((a) => isModelArtifact(a) && a.elementId === 't2')!;
    run();
    expect(isDeleted(indexTrace(trace), t2().id)).toBe(false);
    expect(staleLinks(trace)).toContain('Book->Table of Book');
    run(guiElementIds(one, LIBRARY_ISBN));
    const index = indexTrace(trace);
    expect(isDeleted(index, t2().id)).toBe(true);
    expect(isDeleted(index, trace.artifacts.find((a) => isModelArtifact(a) && a.elementId === 't1')!.id)).toBe(false);
    expect(staleLinks(trace)).toEqual([]);
  });

  it('flags the page when the user edits it by hand after an update', () => {
    const trace = emptyTraceFile('p');
    const first = withColumns([TITLE]);
    const second = withColumns([TITLE, ISBN]);
    derive(trace, undefined, first, LIBRARY, T(0));
    derive(trace, first, second, LIBRARY_ISBN, T(2));
    expect(staleLinks(trace)).toEqual([]);
    const edited: GuiModelLike = { pages: [page('p1', 'Book', [table('t1', { columns: [TITLE, ISBN], 'chart-title': 'Books' })])] };
    recordElementChanges(trace, diffGuiModel(second, edited, LIBRARY_ISBN), { ...ctx, bindings: guiBindings(edited, LIBRARY_ISBN), now: T(3) });
    expect(staleLinks(trace)).toContain('Book->Book');
  });

  it('flags the class-to-column link when the class attribute changes after the update', () => {
    const trace = emptyTraceFile('p');
    const columns = withColumns([TITLE, ISBN]);
    derive(trace, undefined, columns, LIBRARY_ISBN, T(0));
    expect(staleLinks(trace)).toEqual([]);
    const retyped = classModel(
      [cls('book', 'Book'), attr('title', 'book', 'title'), attr('isbn', 'book', 'isbn13'), method('borrow', 'book', 'borrow'),
        cls('author', 'Author'), attr('authorName', 'author', 'name')],
      [assoc('writtenBy', 'book', 'author', { sourceRole: 'books', targetRole: 'author' })],
    );
    editClasses(trace, LIBRARY_ISBN, retyped, T(1));
    expect(staleLinks(trace)).toEqual(expect.arrayContaining(['isbn13->isbn']));
    expect(staleLinks(trace)).not.toContain('title->title');
  });
});

describe('a page the generator fills again', () => {
  const run = (trace: TraceFile, previous: GuiModelLike | undefined, next: GuiModelLike, now: string) =>
    recordElementChanges(trace, diffGuiModel(previous, next, LIBRARY), {
      ...ctx, now, generatorName: GUI_GENERATOR_NAME, bindings: new Map([...guiBindings(next, LIBRARY), ...pageSources(next, LIBRARY)]),
    });
  const tableOf = (id: string, source: string, field: string): GuiComponentLike => ({
    type: 'table', attributes: { id, 'data-source': source, columns: [{ field, columnType: 'field' }] },
  });
  const overview = (...tables: GuiComponentLike[]): GuiModelLike => ({ pages: [page('p1', 'Overview', tables)] });
  /** "source->target" of every out-of-date link to an element that still exists. */
  const staleLinks = (trace: TraceFile) => {
    const index = indexTrace(trace);
    return trace.traceLinks.filter((l) => !isDeleted(index, l.targetId) && outOfDate(index, l).length > 0)
      .map((l) => `${nameOf(trace, l.sourceId)}->${nameOf(trace, l.targetId)}`);
  };
  /** The classes that have a link to the page, by name. */
  const classesOfPage = (trace: TraceFile) =>
    trace.traceLinks.filter((l) => nameOf(trace, l.targetId) === 'Overview').map((l) => nameOf(trace, l.sourceId)).sort();

  it('drops the links from the classes the page no longer shows', () => {
    const trace = emptyTraceFile('p');
    const both = overview(tableOf('t1', 'book', 'title'), tableOf('t2', 'author', 'name'));
    run(trace, undefined, both, '2026-11-11T10:00:00.000Z');
    expect(classesOfPage(trace)).toEqual(['Author', 'Book']);
    // The user deletes the Author table by hand: the page's link from Author stays, out of date.
    const withoutAuthor = overview(tableOf('t1', 'book', 'title'));
    recordElementChanges(trace, diffGuiModel(both, withoutAuthor, LIBRARY), { ...ctx, bindings: guiBindings(withoutAuthor, LIBRARY), now: '2026-11-11T10:01:00.000Z' });
    expect(classesOfPage(trace)).toEqual(['Author', 'Book']);
    // The generator fills the page again: the page shows Book only, so Author's link is gone.
    const filled = overview(tableOf('t1', 'book', 'title'), tableOf('t3', 'book', 'pages'));
    run(trace, withoutAuthor, filled, '2026-11-11T10:02:00.000Z');
    expect(classesOfPage(trace)).toEqual(['Book']);
    expect(staleLinks(trace)).toEqual([]);
  });

  it('keeps the links of a page the run did not touch', () => {
    const trace = emptyTraceFile('p');
    const gui: GuiModelLike = { pages: [page('p1', 'Overview', [tableOf('t1', 'book', 'title')]), page('p2', 'Authors', [tableOf('t2', 'author', 'name')])] };
    run(trace, undefined, gui, '2026-11-11T10:00:00.000Z');
    const next: GuiModelLike = { pages: [page('p1', 'Overview', [tableOf('t1', 'book', 'title'), tableOf('t3', 'book', 'pages')]), gui.pages![1]] };
    run(trace, gui, next, '2026-11-11T10:01:00.000Z');
    expect(trace.traceLinks.filter((l) => nameOf(trace, l.targetId) === 'Authors').map((l) => nameOf(trace, l.sourceId))).toEqual(['Author']);
  });
});

describe('a page the user named', () => {
  const named = (name: string, naming?: Record<string, unknown>): GuiModelLike => ({
    pages: [{ ...page('p1', name, [table('t1')]), ...(naming && { page_naming: naming }) } as GuiModelLike['pages'] extends (infer P)[] | undefined ? P : never],
  });
  const run = (trace: TraceFile, previous: GuiModelLike | undefined, next: GuiModelLike, now: string) =>
    recordElementChanges(trace, diffGuiModel(previous, next, LIBRARY), {
      ...ctx, now, generatorName: GUI_GENERATOR_NAME, bindings: new Map([...guiBindings(next, LIBRARY), ...pageSources(next, LIBRARY)]),
    });
  /** The rule of the link from the class Book to the page, which says why the page is called as it is. */
  const isScreen = (trace: TraceFile, artifactId: string) => {
    const artifact = trace.artifacts.find((a) => a.id === artifactId);
    return !!artifact && isModelArtifact(artifact) && artifact.elementType === 'Screen';
  };
  const ruleOfPage = (trace: TraceFile) =>
    trace.traceLinks.filter((l) => nameOf(trace, l.sourceId) === 'Book' && isScreen(trace, l.targetId))
      .map((l) => l.evidence[0].type === 'RuleEvidence' && l.evidence[0].rule);

  it('derives the page from its class by how the page was named', () => {
    expect(pageSources(named('Your books', { classId: 'book', how: 'custom', text: '' }), LIBRARY).get('p1')?.[0].rule)
      .toBe(`${PAGE_NAMED_RULE}: the class "Book" is called "Your books" in the GUI (custom name)`);
    expect(pageSources(named('My Books', { classId: 'book', how: 'prefix', text: 'My' }), LIBRARY).get('p1')?.[0].rule)
      .toBe(`${PAGE_NAMED_RULE}: the class "Book" is called "My Books" in the GUI (prefix "My")`);
    // A page called as its class is has no such rule; one named for a class that is gone is derived from what it shows
    expect(pageSources(named('Books'), LIBRARY).get('p1')?.[0].rule).toBeUndefined();
    expect(pageSources(named('Books', { classId: 'gone', how: 'custom', text: '' }), LIBRARY).get('p1')?.map((b) => b.rule)).toEqual([undefined]);
  });

  it('links the class to its page with the way the page was named, in place of the plain rule', () => {
    const trace = emptyTraceFile('p');
    run(trace, undefined, named('Your books', { classId: 'book', how: 'custom', text: '' }), '2026-11-11T10:00:00.000Z');
    expect(ruleOfPage(trace)).toEqual([`${PAGE_NAMED_RULE}: the class "Book" is called "Your books" in the GUI (custom name)`]);
  });

  it('names the link again when the generator runs again with another name, and leaves no link out of date', () => {
    const trace = emptyTraceFile('p');
    const first = named('Your books', { classId: 'book', how: 'custom', text: '' });
    run(trace, undefined, first, '2026-11-11T10:00:00.000Z');
    const second = named('My Books', { classId: 'book', how: 'prefix', text: 'My' });
    run(trace, first, second, '2026-11-11T10:01:00.000Z');
    expect(ruleOfPage(trace)).toEqual([`${PAGE_NAMED_RULE}: the class "Book" is called "My Books" in the GUI (prefix "My")`]);
    const index = indexTrace(trace);
    expect(trace.traceLinks.filter((l) => !isDeleted(index, l.targetId) && outOfDate(index, l).length > 0)).toEqual([]);
  });

  it('goes back to the plain rule when the page is called as its class again', () => {
    const trace = emptyTraceFile('p');
    run(trace, undefined, named('Your books', { classId: 'book', how: 'custom', text: '' }), '2026-11-11T10:00:00.000Z');
    run(trace, named('Your books', { classId: 'book', how: 'custom', text: '' }), named('Books'), '2026-11-11T10:01:00.000Z');
    expect(ruleOfPage(trace)).toEqual([GUI_BINDING_RULE]);
  });

  it('drops the link made by the naming once the page no longer shows the class', () => {
    const trace = emptyTraceFile('p');
    const authors = (naming?: Record<string, unknown>) => ({ pages: [{ ...page('p1', 'Authors', [table('t2', { 'data-source': 'author' })]), ...(naming && { page_naming: naming }) }] }) as GuiModelLike;
    run(trace, undefined, named('Your books', { classId: 'book', how: 'custom', text: '' }), '2026-11-11T10:00:00.000Z');
    run(trace, named('Your books', { classId: 'book', how: 'custom', text: '' }), authors(), '2026-11-11T10:01:00.000Z');
    expect(ruleOfPage(trace)).toEqual([]);
  });
});

describe('a renamed class attribute', () => {
  it('leaves no link out of date once the generator renames its column in place', () => {
    const trace = emptyTraceFile('p');
    const run = (prev: GuiModelLike | undefined, next: GuiModelLike, classes: ClassModelLike, now: string) =>
      recordElementChanges(trace, diffGuiModel(prev, next, classes), {
        ...ctx, now, generatorName: GUI_GENERATOR_NAME, bindings: new Map([...guiBindings(next, classes), ...pageSources(next, classes)]),
      });
    const cols = (...f: string[]): GuiModelLike => ({ pages: [page('p1', 'Book', [table('t1', { columns: f.map((x) => ({ field: x, columnType: 'field' })) })])] });
    const before = classModel([cls('book', 'Book'), attr('title', 'book', 'title')], []);
    const renamed = classModel([cls('book', 'Book'), attr('title', 'book', 'titleText')], []);
    run(undefined, cols('title'), before, '2026-11-11T10:00:00.000Z');
    recordElementChanges(trace, diffClassModel(before, renamed), {
      ...ctx, modelType: 'DomainModel', diagramId: 'cd', diagramTitle: 'Library', now: '2026-11-11T10:01:00.000Z', bindings: undefined, boundModel: undefined,
    });
    const index = indexTrace(trace);
    expect(trace.traceLinks.filter((l) => outOfDate(index, l).length > 0).map((l) => nameOf(trace, l.targetId))).toEqual(['Book', 'Table of Book', 'title']); // not regenerated yet
    run(cols('title'), cols('titleText'), renamed, '2026-11-11T10:02:00.000Z');
    const after = indexTrace(trace);
    expect(trace.traceLinks.filter((l) => outOfDate(after, l).length > 0)).toEqual([]);
    expect(trace.traceLinks.map((l) => `${nameOf(trace, l.sourceId)}->${nameOf(trace, l.targetId)}`)).toContain('titleText->titleText');
  });
});

describe('recording a GUI diagram in the project trace', () => {
  beforeEach(() => setTraceStorage(memoryTraceStorage()));

  it('links the GUI to the class diagram it references', async () => {
    const project = {
      id: 'p-gui', name: 'Library', owner: 'Ada', settings: { traceabilityEnabled: true },
      currentDiagramIndices: {},
      diagrams: {
        ClassDiagram: [{ id: 'cd', title: 'Library', model: LIBRARY }],
        GUINoCodeDiagram: [{ id: 'gui', title: 'Library GUI', model: {}, references: { ClassDiagram: 'cd' } }],
      },
    } as unknown as BesserProject;
    recordGuiDiagramUpdate(project, project.diagrams.GUINoCodeDiagram[0], undefined, GUI, 'derivation');
    await flushTraceSaves();
    const trace = await loadProjectTrace(project.id);
    expect(trace.operations.map((o) => o.type)).toEqual(['ModelingSession']);
    const classDiagram = trace.artifacts.find((a) => isModelArtifact(a) && a.elementId === 'cd');
    expect(classDiagram).toMatchObject({ elementType: 'DomainModel', name: 'Library' });
    expect(trace.traceLinks).toHaveLength(6);
  });
});
