import type { Component, Editor, Page } from 'grapesjs';
import {
  endId, getClassMetadata, getClassOptions, getElementNameById, getEnumerationLiterals, getFormEnds, getMethodsByClassId, getModelNames,
  withOneClassDiagram,
} from './diagram-helpers';
import type { EndMetadata } from './utils/classBindingHelpers';
import { isGoneEnd, ownName } from './utils/modelNames';
import { endNamed } from './utils/recordRelations';
import { attributeAt, mapReferences, type Context, type FieldRef, type Names, type Place } from './utils/references';
import { readList } from './utils/traitValues';
import type { GrapesJSProjectData, ModelNames } from '../../../shared/types/project';
import { BASE_SNAPSHOT_FIELD, VARIANT_FIELD } from '../../../shared/utils/buildWebAppVersions';

const KEY = 'besserModelNames';
/** Sent when the pages follow the class diagram: what they lost, or do not show yet, can have changed. */
export const MODEL_FOLLOWED = 'gui:model-followed';

type End = EndMetadata & { id: string };

/**
 * Gives every reference the name that what it means has now. What was renamed is known by its id and the name the pages
 * were written with; what was deleted and made again, by its name. What is gone stays as it is, to be told and repaired.
 */
class Follower implements Names {
  private readonly current = getModelNames();
  /** The names the pages get: those of now, without the ones that are half typed. */
  private readonly next: Record<string, string>;
  private readonly ends = new Map<string, End[]>();

  /** `known`: the names in the pages; `pairs`: those that a project without them has beside an id. */
  constructor(private readonly known: ModelNames | undefined, private readonly pairs: Map<string, Set<string>>) {
    const count = new Map<string, number>();
    Object.values(this.current).forEach((name) => count.set(name, (count.get(name) ?? 0) + 1));
    // Without a name, or with the name of another one, nothing could tell later what the page means
    this.next = Object.fromEntries(Object.entries(this.current).map(([id, name]) =>
      [id, ownName(name) === '' || count.get(name)! > 1 ? this.known?.names[id] ?? name : name]));
  }

  /** What the pages know once they follow. What is gone stays known, for an undo and to say its name. */
  names(): ModelNames {
    const names = this.known?.names ?? this.current;
    const now = new Set(Object.values(this.next));
    const before = new Set(Object.values(names));
    const gone = Object.entries(names).filter(([id, name]) => !(id in this.next) && !now.has(name));
    const added = Object.keys(this.next).filter((id) => !(id in names) && !before.has(this.next[id]));
    return {
      names: { ...Object.fromEntries(gone), ...this.next },
      news: [...(this.known?.news ?? []).filter((id) => id in this.next), ...added],
    };
  }

  private nameOf = (id: string): string => ownName(this.next[id] ?? '');
  private wasNamed = (id: string, name: string): boolean =>
    (this.known ? id in this.known.names && ownName(this.known.names[id]) === name : this.pairs.get(id)?.has(name) ?? false);
  /** The name of something that is gone, by its id. */
  private goneName = (id: string | undefined): string | undefined =>
    (id && !(id in this.current) && this.known?.names[id] ? ownName(this.known.names[id]) : undefined);
  /** The one of `all` that a name or an id means, which is not always there. */
  private find<T extends { id: string }>(all: T[], reference: string | undefined): T | undefined {
    if (!reference) return undefined;
    const name = this.goneName(reference) ?? reference;
    return all.find(({ id }) => id === reference) ?? all.find(({ id }) => this.wasNamed(id, name)) ?? all.find(({ id }) => this.nameOf(id) === name);
  }

  source(reference: string): string {
    return this.find(getClassOptions().map(({ value }) => ({ id: value })), reference)?.id ?? reference;
  }

  field(classId: string, field: FieldRef): FieldRef {
    const attributes = getClassMetadata(classId)?.attributes ?? [];
    const { id, name } = field;
    const attribute = attributes.find((one) => one.id === id) ?? this.find(attributes, this.goneName(id) ?? name);
    if (attribute) {
      // A setting with the id alone keeps one
      const isId = id === undefined && (name === attribute.id || this.goneName(name) !== undefined);
      return isId ? { name: attribute.id } : { id: attribute.id, name: this.nameOf(attribute.id) };
    }
    if (!name) return field;
    const [role, ...path] = name.split('.');
    const end = this.findEnd(classId, role);
    if (end && path.length > 0) return { ...field, name: [this.roleNow(end, role), this.field(end.value, { name: path.join('.') }).name].join('.') };
    if (end) return { ...field, name: this.roleNow(end, role) };
    // The key of the related record: "customer_id"
    const owner = /_id$/.test(name) ? this.findEnd(classId, name.replace(/_id$/, '')) : undefined;
    return owner ? { ...field, name: `${this.roleNow(owner, name.replace(/_id$/, ''))}_id` } : field;
  }

  end(classId: string, role: string, { setting }: Place, to?: string): string {
    const end = this.findEnd(classId, role);
    if (end) return this.roleNow(end, role);
    // A column of an older project says the class only, or an end that had another name: the app shows the one there is
    if (setting === 'context-end' || isGoneEnd(this.known, role)) return role;
    const ends = this.endsOf(classId).filter(({ value }) => value === to);
    return ends.length === 1 ? ends[0].role : role;
  }

  method(classId: string, method: string): string {
    const found = this.find(getMethodsByClassId(classId), method);
    if (!found) return method;
    return found.id === method || this.goneName(method) !== undefined ? found.id : this.nameOf(found.id);
  }

  value(classId: string, field: string, value: string): string {
    const attribute = attributeAt(classId, this.field(classId, { name: field }).name ?? field);
    const literal = ((attribute && getEnumerationLiterals(attribute.type)) ?? []).find(({ id }) => this.wasNamed(id, value));
    return literal ? this.nameOf(literal.id) : value;
  }

  private endsOf(classId: string): End[] {
    const ends = this.ends.get(classId) ?? getFormEnds(classId).map((end) => ({ ...end, id: endId(end) }));
    this.ends.set(classId, ends);
    return ends;
  }

  private findEnd(classId: string, role: string): End | undefined {
    const ends = this.endsOf(classId);
    return ends.find(({ id }) => this.wasNamed(id, role)) ?? (endNamed(ends, role) as End | undefined)
      // A filter has the name of a class in lower case, as the records of the app do
      ?? (role === role.toLowerCase() ? ends.find(({ id }) => ownName(this.known?.names[id] ?? '').toLowerCase() === role) : undefined);
  }

  private roleNow(end: End, stored: string): string {
    const before = ownName(this.known?.names[end.id] ?? end.role);
    const now = this.nameOf(end.id);
    const isLower = stored !== before && stored === before.toLowerCase() && now === getElementNameById(end.value);
    return isLower ? now.toLowerCase() : now;
  }
}

/** A component of the open editor or of stored pages. */
interface Part {
  attributes: Record<string, any>;
  get: (property: string) => any;
  parts: Part[];
  change: (attributes: Record<string, any>, properties: Record<string, any>) => void;
}

const livePart = (component: Component): Part => ({
  attributes: component.getAttributes(),
  get: (property) => component.get(property as any),
  parts: component.components().models.map(livePart),
  change: (attributes, properties) => {
    component.addAttributes(attributes);
    // The canvas draws what these settings of a widget say
    component.set({ ...Object.fromEntries(Object.entries(attributes).filter(([name]) => !name.startsWith('data-'))), ...properties } as any);
  },
});

const storedPart = (node: any): Part => ({
  attributes: node?.attributes ?? {},
  get: (property) => node?.[property],
  parts: (Array.isArray(node?.components) ? node.components : []).map(storedPart),
  change: (attributes, properties) => {
    node.attributes = { ...node.attributes, ...attributes };
    Object.assign(node, properties);
  },
});

/** The settings of a component that hold the same as an attribute, under another name than without "data-". */
const COPIES: Record<string, string> = {
  'data-method-name': 'method', 'data-method': 'method', 'data-label': 'input-label', 'data-options': 'select-options',
};

const isSame = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

const isForm = (part: Part): boolean => part.attributes['data-gui-type'] === 'Form' || part.get('tagName') === 'form';

/** Give the settings of one part what `names` says. Whether one changed. */
function changePart(part: Part, context: Context, names: Names): boolean {
  const before = part.attributes;
  let changes: Record<string, unknown>;
  try {
    changes = mapReferences(before, { ...context, runsMethod: part.get('action-type') === 'run-method' }, names);
  } catch (error) {
    // The settings of one part that cannot be read keep the others from nothing
    console.error('[GUI] The settings of a component could not follow the class diagram:', before, error);
    return false;
  }
  const copies = Object.entries(changes).flatMap(([name, value]) => [name, name.replace(/^data-/, ''), COPIES[name]]
    .filter((property) => property && part.get(property) !== undefined && isSame(part.get(property), before[name]))
    .map((property) => [property, value]));
  const hasChanged = Object.keys(changes).length > 0;
  if (hasChanged) part.change(changes, Object.fromEntries(copies));
  return hasChanged;
}

/** Whether something in the part, or in what it holds, changed. */
function followPart(part: Part, context: Context, names: Names): boolean {
  const before = part.attributes;
  const hasChanged = changePart(part, context, names);
  const formClass = isForm(part) ? before['data-source'] && names.source(before['data-source'], { setting: 'data-source' }) : context.formClass;
  return part.parts.map((child) => followPart(child, { ...context, formClass }, names)).some(Boolean) || hasChanged;
}

/** Give the settings of one component of the open editor what `names` says. */
export function changeReferences(component: Component, page: Page, names: Names): void {
  let form = component.parent();
  while (form && !isForm(livePart(form))) form = form.parent();
  changePart(livePart(component), { recordClass: page.get('record_class' as any), formClass: form?.getAttributes()['data-source'] }, names);
}

/** The versions of a page for user profiles, and the page they were made from, are stored as text. */
function followVersions(stored: unknown, context: Context, names: Names): string | undefined {
  if (typeof stored !== 'string') return undefined;
  try {
    const versions = JSON.parse(stored);
    const components = [versions].flat().flatMap((version: any) => (version?.snapshot ?? version)?.components ?? []);
    return components.map((component: any) => followPart(storedPart(component), context, names)).some(Boolean) ? JSON.stringify(versions) : undefined;
  } catch {
    return undefined;
  }
}

interface PageAccess {
  roots: Part[];
  get: (field: string) => unknown;
  set: (field: string, value: string) => void;
}

function followPages(pages: PageAccess[], known: ModelNames | undefined): { isChanged: boolean; modelNames: ModelNames } {
  const names = new Follower(known, known ? new Map() : pairsIn(pages));
  const isChanged = pages.map((page) => {
    const recordClass = page.get('record_class');
    const context: Context = { recordClass: recordClass && names.source(String(recordClass)) };
    if (recordClass && context.recordClass !== recordClass) page.set('record_class', context.recordClass as string);
    const versions = [VARIANT_FIELD, BASE_SNAPSHOT_FIELD].map((field) => {
      const followed = followVersions(page.get(field), context, names);
      if (followed) page.set(field, followed);
      return Boolean(followed);
    });
    return page.roots.map((root) => followPart(root, context, names)).some(Boolean) || versions.some(Boolean) || context.recordClass !== recordClass;
  }).some(Boolean);
  return { isChanged, modelNames: names.names() };
}

/** Columns, record fields and form fields have the id of their attribute beside its name. */
function pairsIn(pages: PageAccess[]): Map<string, Set<string>> {
  const pairs = new Map<string, Set<string>>();
  const add = (id: unknown, name: unknown) => {
    if (typeof id === 'string' && id && typeof name === 'string' && name) pairs.set(id, (pairs.get(id) ?? new Set()).add(name));
  };
  const visit = ({ attributes, parts }: Part) => {
    add(attributes['data-field-id'], attributes['data-field-name']);
    [...readList(attributes.columns), ...readList(attributes.fields)].forEach((column) => {
      add(column.fieldId, column.field);
      add(column.lookupFieldId, column.lookupField);
    });
    parts.forEach(visit);
  };
  pages.forEach(({ roots }) => roots.forEach(visit));
  return pairs;
}

/** What the pages of an open editor call the parts of the class diagram. */
export const modelNamesOf = (editor: Editor): ModelNames | undefined => editor.getModel().get(KEY);
export const setModelNames = (editor: Editor, names: ModelNames | undefined): void => void editor.getModel().set(KEY, names);

/** Keep the project's `modelNames` from load to save: GrapesJS drops the keys of a project it does not know. */
export function setupModelNames(editor: Editor): void {
  editor.on('project:load', ({ project }) => setModelNames(editor, project.modelNames));
  editor.on('project:get', ({ project }) => {
    const names = modelNamesOf(editor);
    if (names) project.modelNames = names;
  });
}

/**
 * Let the open pages follow the class diagram: what was renamed keeps its columns, fields, conditions and formulas, and
 * what an older project named only gets the id beside the name. Whether a page changed.
 */
export function followModel(editor: Editor): boolean {
  const pages = editor.Pages.getAll().map((page): PageAccess => ({
    roots: [livePart(page.getMainComponent())],
    get: (field) => page.get(field as any),
    set: (field, value) => void page.set(field as any, value),
  }));
  let followed: ReturnType<typeof followPages> | undefined;
  let failure: unknown;
  // Upkeep, not an edit of the user: keep it off the undo stack, which `skip` leaves off after an error
  editor.UndoManager.skip(() => {
    try {
      followed = withOneClassDiagram(() => followPages(pages, modelNamesOf(editor)));
    } catch (error) {
      failure = error;
    }
  });
  if (!followed) throw failure;
  setModelNames(editor, followed.modelNames);
  editor.trigger(MODEL_FOLLOWED);
  return followed.isChanged;
}

/** The same for stored pages: gives a copy that follows, or the pages themselves when they do already. */
export function followModelInData(gui: GrapesJSProjectData): GrapesJSProjectData {
  const copy = structuredClone(gui);
  const { isChanged, modelNames } = withOneClassDiagram(() => followPages((copy.pages ?? []).map((page): PageAccess => ({
    roots: (page.frames ?? []).map((frame: any) => storedPart(frame.component)),
    get: (field) => page[field],
    set: (field, value) => { page[field] = value; },
  })), gui.modelNames));
  return isChanged || !isSame(modelNames, gui.modelNames) ? { ...copy, modelNames } : gui;
}
