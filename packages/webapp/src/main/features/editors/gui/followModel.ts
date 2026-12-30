import type { Component, Editor, Page } from 'grapesjs';
import {
  endId, getClassMetadata, getClassOptions, getElementNameById, getEnumerationLiterals, getFormEnds, getMethodsByClassId, getModelNames,
  withOneClassDiagram,
} from './diagram-helpers';
import type { AttributeMetadata, EndMetadata } from './utils/classBindingHelpers';
import { isGoneEnd, nameOnPages, ownName, plainValue } from './utils/modelNames';
import { mapReferences, type Context, type FieldRef, type Names, type Place } from './utils/references';
import { readList } from './utils/traitValues';
import type { GrapesJSProjectData, ModelNames } from '../../../shared/types/project';
import { BASE_SNAPSHOT_FIELD, getPageVariants, openVariantId, VARIANT_FIELD, VERSION_FIELDS } from '../../../shared/utils/buildWebAppVersions';

const KEY = 'besserModelNames';
/** Sent when the pages follow the class diagram: what they lost, or do not show yet, can have changed. */
export const MODEL_FOLLOWED = 'gui:model-followed';

type End = EndMetadata & { id: string };

/** Several names by id. */
type NamesById = Map<string, Set<string>>;

const addName = (all: NamesById, id: string, name: string): void => void all.set(id, (all.get(id) ?? new Set()).add(name));

/**
 * Gives every reference the name that what it means has now. What was renamed is known by its id and the name the pages
 * were written with; what was deleted and made again, by its name. What is gone stays as it is, to be told and repaired.
 * A rename waits as long as its new name could mean something else on the pages: afterwards nothing could tell the two apart.
 */
class Follower implements Names {
  private readonly current = getModelNames();
  private readonly ends = new Map<string, End[]>();
  /** The ids of what was renamed and keeps, for now, the name it has on the pages. */
  private readonly waiting = new Set<string>();
  /** The ids among which a name means one thing: the fields of a class, its methods, the values of an enumeration, the classes. */
  private readonly scopes = new Map<string, string[]>();
  /** The names on the pages that mean nothing the class diagram has, by scope. */
  private readonly lost: NamesById = new Map();

  /**
   * `known`: the names in the pages. `others`: names they can have as well, in a project without `known` those beside an id.
   * `survey` lets a follower go over the pages without changing them.
   */
  constructor(private readonly known: ModelNames | undefined, private readonly others: NamesById, survey: (names: Names) => void) {
    const renamed = Object.keys(this.current).filter((id) => known?.names[id] !== undefined && ownName(known.names[id]) !== ownName(this.current[id]));
    if (renamed.length === 0) return;
    renamed.forEach((id) => this.waiting.add(id));
    survey(this);
    const scopesOf = new Map(renamed.map((id) => [id, this.scopesOf(id)]));
    const isLost = (id: string, name: string) => scopesOf.get(id)!.some(([scope]) => this.lost.get(scope)?.has(name));
    renamed.filter((id) => ownName(this.current[id]) !== '' && !isLost(id, ownName(this.current[id]))).forEach((id) => this.waiting.delete(id));
    // One that waits keeps its name from the others, until none has to wait any more
    const isShared = (id: string) => scopesOf.get(id)!.some(([, ids]) => ids.some((other) => other !== id && this.nameOf(other) === this.nameOf(id)));
    for (let shared = renamed; shared.length > 0;) {
      shared = renamed.filter((id) => !this.waiting.has(id) && isShared(id));
      shared.forEach((id) => this.waiting.add(id));
    }
  }

  private scopesOf(id: string): [string, string[]][] {
    if (this.scopes.size === 0) this.findScopes();
    return [...this.scopes].filter(([, ids]) => ids.includes(id));
  }

  private findScopes(): void {
    const classes = getClassOptions().map(({ value }) => value);
    this.scopes.set('classes', classes);
    classes.forEach((classId) => {
      const attributes = getClassMetadata(classId)?.attributes ?? [];
      this.scopes.set(`fields ${classId}`, [...attributes, ...this.endsOf(classId)].map(({ id }) => id));
      this.scopes.set(`methods ${classId}`, getMethodsByClassId(classId).map(({ id }) => id));
      attributes.forEach(({ type }) => this.scopes.set(`values ${type}`, (getEnumerationLiterals(type) ?? []).map(({ id }) => id)));
    });
  }

  /** What the pages know once they follow. What is gone stays known, for an undo and to say its name. */
  names(): ModelNames {
    const names = this.known?.names ?? this.current;
    const next = Object.fromEntries(Object.entries(this.current).map(([id, name]) => [id, name.slice(0, name.indexOf('.') + 1) + this.nameOf(id)]));
    const living = Object.keys(next).filter((id) => id in names);
    const inUse = new Set(living.map((id) => ownName(next[id])));
    // A second one of a name stays unknown while the pages mean the first one by it, which a rename could not tell from it
    const isSecond = (id: string) => inUse.has(ownName(next[id])) && (living.some((other) => next[other] === next[id])
      || this.scopesOf(id).some(([, ids]) => ids.some((other) => other in names && this.nameOf(other) === this.nameOf(id))));
    const added = Object.keys(next).filter((id) => !(id in names) && !isSecond(id));
    const madeAgain = new Set(added.map((id) => next[id]));
    const gone = Object.entries(names).filter(([id]) => !(id in next));
    const goneNames = new Set(gone.map(([, name]) => name));
    return {
      names: Object.fromEntries([...gone.filter(([, name]) => !madeAgain.has(name)), ...[...living, ...added].map((id) => [id, next[id]])]),
      news: [...(this.known?.news ?? []).filter((id) => id in next), ...added.filter((id) => !goneNames.has(next[id]))],
    };
  }

  /** The name that something has on the pages once they follow. */
  private nameOf = (id: string): string => ownName((this.waiting.has(id) ? this.known!.names[id] : this.current[id]) ?? '');
  /** The name of something that is gone, by its id. */
  private goneName = (id: string | undefined): string | undefined =>
    (id && !(id in this.current) && this.known?.names[id] ? ownName(this.known.names[id]) : undefined);

  /**
   * The one of `all` that a name or an id on the pages means, which is not always there. The name it has now is only a
   * sign for one that the pages did not know: another one that got the name since is not what they mean.
   */
  private find<T extends { id: string }>(all: T[], reference: string | undefined): T | undefined {
    if (!reference) return undefined;
    const name = this.goneName(reference) ?? reference;
    const names = this.known?.names ?? {};
    const its = (is: (id: string) => boolean) => all.filter(({ id }) => is(id));
    const meant = [its((id) => id === reference), its((id) => id in names && ownName(names[id]) === name),
      its((id) => this.others.get(id)?.has(name) ?? false), its((id) => !(id in names) && this.nameOf(id) === name)].find((found) => found.length > 0);
    // Two had the name, and one has another now: nothing says which one the page means
    return meant?.every(({ id }) => this.nameOf(id) === this.nameOf(meant[0].id)) ? meant[0] : undefined;
  }

  /** Notes a reference to something that is gone, which keeps its name from the others. */
  private lose(scope: string, reference: string): void {
    addName(this.lost, scope, this.goneName(reference) ?? reference);
  }

  source(reference: string): string {
    const found = this.find(getClassOptions().map(({ value }) => ({ id: value })), reference);
    if (!found) this.lose('classes', reference);
    return found?.id ?? reference;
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
    if (!name) {
      if (id) this.lose(`fields ${classId}`, id);
      return field;
    }
    const [role, ...path] = name.split('.');
    const end = this.findEnd(classId, role);
    if (end && path.length > 0) return { ...field, name: [this.roleNow(end, role), this.field(end.value, { name: path.join('.') }).name].join('.') };
    if (end) return { ...field, name: this.roleNow(end, role) };
    // The key of the related record: "customer_id"
    const owner = /_id$/.test(name) ? this.findEnd(classId, name.replace(/_id$/, '')) : undefined;
    if (owner) return { ...field, name: `${this.roleNow(owner, name.replace(/_id$/, ''))}_id` };
    // Every record has an id, also when the class does not say so
    if (name !== 'id') [name, this.goneName(id) ?? name, role].forEach((one) => this.lose(`fields ${classId}`, one));
    return field;
  }

  end(classId: string, role: string, { setting }: Place, to?: string): string {
    const end = this.findEnd(classId, role);
    if (end) return this.roleNow(end, role);
    if (role) this.lose(`fields ${classId}`, role);
    // A column of an older project says the class only, or an end that had another name: the app shows the one there is
    if (setting === 'context-end' || isGoneEnd(this.known, role)) return role;
    const ends = this.endsOf(classId).filter(({ value }) => value === to);
    return ends.length === 1 ? this.nameOf(ends[0].id) : role;
  }

  method(classId: string, method: string): string {
    const found = this.find(getMethodsByClassId(classId), method);
    if (!found) {
      this.lose(`methods ${classId}`, method);
      return method;
    }
    return found.id === method || this.goneName(method) !== undefined ? found.id : this.nameOf(found.id);
  }

  value(classId: string, field: string, value: string): string {
    const type = this.attributeOf(classId, field)?.type;
    const literals = type && getEnumerationLiterals(type);
    if (!literals) return value;
    const literal = this.find(literals, value);
    if (literal) return this.nameOf(literal.id);
    // Written in other letters, which are only changed when the value gets another name
    const alike = literals.filter((one) => plainValue(nameOnPages(this.known, one)) === plainValue(value));
    if (alike.length === 1) return plainValue(this.nameOf(alike[0].id)) === plainValue(value) ? value : this.nameOf(alike[0].id);
    this.lose(`values ${type}`, value);
    return value;
  }

  /** The attribute that a name on the pages means, also behind the ends it follows. */
  private attributeOf(classId: string, field: string): AttributeMetadata | undefined {
    const own = this.find(getClassMetadata(classId)?.attributes ?? [], field);
    const dot = field.indexOf('.');
    const end = own || dot < 1 ? undefined : this.findEnd(classId, field.slice(0, dot));
    return end ? this.attributeOf(end.value, field.slice(dot + 1)) : own;
  }

  private endsOf(classId: string): End[] {
    const ends = this.ends.get(classId) ?? getFormEnds(classId).map((end) => ({ ...end, id: endId(end) }));
    this.ends.set(classId, ends);
    return ends;
  }

  private findEnd(classId: string, role: string): End | undefined {
    const ends = this.endsOf(classId);
    // One without a role was stored under the name of its class, and is called that in lower case once there are two
    return this.find(ends, role) ?? this.find(ends, role.toLowerCase())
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

/** The same part, or page, that cannot be changed. */
const readOnly = (part: Part): Part => ({ ...part, parts: part.parts.map(readOnly), change: () => {} });

/** A page to look at: the version that is open is its content, and what is stored of that version is a former one. */
function readOnlyPage(page: PageAccess): PageAccess {
  const stored = Object.fromEntries(VERSION_FIELDS.map((field) => [field, page.get(field)]));
  const open = openVariantId(stored);
  const others: Record<string, unknown> = {
    [VARIANT_FIELD]: JSON.stringify(getPageVariants(stored).filter(({ id }) => id !== open)),
    [BASE_SNAPSHOT_FIELD]: open ? stored[BASE_SNAPSHOT_FIELD] : undefined,
  };
  return { roots: page.roots.map(readOnly), get: (field) => (field in others ? others[field] : page.get(field)), set: () => {} };
}

function followPages(pages: PageAccess[], known: ModelNames | undefined, former: NamesById = new Map()): { isChanged: boolean; modelNames: ModelNames } {
  const names = new Follower(known, known ? former : pairsIn(pages), (survey) => pages.forEach((page) => followPage(readOnlyPage(page), survey)));
  const isChanged = pages.map((page) => followPage(page, names)).some(Boolean);
  return { isChanged, modelNames: names.names() };
}

/** Whether something on the page changed. */
function followPage(page: PageAccess, names: Names): boolean {
  const recordClass = page.get('record_class');
  const context: Context = { recordClass: recordClass && names.source(String(recordClass), { setting: 'record_class' }) };
  if (recordClass && context.recordClass !== recordClass) page.set('record_class', context.recordClass as string);
  const versions = [VARIANT_FIELD, BASE_SNAPSHOT_FIELD].map((field) => {
    const followed = followVersions(page.get(field), context, names);
    if (followed) page.set(field, followed);
    return Boolean(followed);
  });
  return page.roots.map((root) => followPart(root, context, names)).some(Boolean) || versions.some(Boolean) || context.recordClass !== recordClass;
}

/** Columns, record fields and form fields have the id of their attribute beside its name. */
function pairsIn(pages: PageAccess[]): NamesById {
  const pairs: NamesById = new Map();
  const add = (id: unknown, name: unknown) => {
    if (typeof id === 'string' && id && typeof name === 'string' && name) addName(pairs, id, name);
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
/** The names that the pages of an open editor had before a rename: a step of its undo history brings them back. */
const formerNames = new WeakMap<Editor, NamesById>();

/** Keep the project's `modelNames` from load to save: GrapesJS drops the keys of a project it does not know. */
export function setupModelNames(editor: Editor): void {
  editor.on('project:load', ({ project }) => setModelNames(editor, project.modelNames));
  editor.on('project:get', ({ project }) => {
    const names = modelNamesOf(editor);
    if (names) project.modelNames = names;
  });
  editor.on('undo redo', () => {
    if (formerNames.get(editor)?.size) followModel(editor);
  });
}

/** Whether something else of the same class had this name ("Order.email"), as far as the open editor knows. */
function hadName(name: string, id: string, known: ModelNames, former: NamesById): boolean {
  const owner = name.slice(0, name.indexOf('.') + 1);
  return Object.entries(known.names).some(([other, its]) =>
    other !== id && (its === name || (its.startsWith(owner) && Boolean(former.get(other)?.has(ownName(name))))));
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
  const known = modelNamesOf(editor);
  const former: NamesById = formerNames.get(editor) ?? new Map();
  let followed: ReturnType<typeof followPages> | undefined;
  let failure: unknown;
  // Upkeep, not an edit of the user: keep it off the undo stack, which `skip` leaves off after an error
  editor.UndoManager.skip(() => {
    try {
      followed = withOneClassDiagram(() => followPages(pages, known, former));
    } catch (error) {
      failure = error;
    }
  });
  if (!followed) throw failure;
  const { names } = followed.modelNames;
  const renamed = Object.entries(known?.names ?? {}).filter(([id, name]) => id in names && names[id] !== name);
  // In a step from before, a name that something else had would mean the wrong one
  if (renamed.some(([id]) => hadName(names[id], id, known!, former))) editor.UndoManager.clear();
  renamed.forEach(([id, name]) => addName(former, id, ownName(name)));
  formerNames.set(editor, former);
  setModelNames(editor, followed.modelNames);
  editor.trigger(MODEL_FOLLOWED);
  return followed.isChanged;
}

/** The same for stored pages: gives a copy that follows, or the pages themselves when they do already. */
export const followModelInData = (gui: GrapesJSProjectData): GrapesJSProjectData => withOneClassDiagram(() => followStored(gui));

/** The same for pages that the assistant wrote, which can have renamed something and used its new name in one go. */
export const followModelInReply = (gui: GrapesJSProjectData): GrapesJSProjectData => withOneClassDiagram(() => {
  const known = new Set(Object.values(gui.modelNames?.names ?? {}));
  const newNames: NamesById = new Map();
  Object.entries(getModelNames()).filter(([, name]) => !known.has(name)).forEach(([id, name]) => addName(newNames, id, ownName(name)));
  return followStored(gui, newNames);
});

const storedPages = (gui: GrapesJSProjectData): PageAccess[] => (gui.pages ?? []).map((page) => ({
  roots: (page.frames ?? []).map((frame: any) => storedPart(frame.component)),
  get: (field) => page[field],
  set: (field, value) => { page[field] = value; },
}));

/** The classes that stored pages refer to, by id or by name, each as often as they do. */
export function classesOnPages(gui: GrapesJSProjectData): string[] {
  const classes: string[] = [];
  const note: Names = {
    source: (reference) => { classes.push(reference); return reference; },
    field: (_classId, field) => field, end: (_classId, role) => role, method: (_classId, method) => method, value: (_classId, _field, value) => value,
  };
  storedPages(gui).forEach((page) => followPage(readOnlyPage(page), note));
  return classes;
}

function followStored(gui: GrapesJSProjectData, newNames?: NamesById): GrapesJSProjectData {
  const copy = structuredClone(gui);
  const { isChanged, modelNames } = followPages(storedPages(copy), gui.modelNames, newNames);
  return isChanged || !isSame(modelNames, gui.modelNames) ? { ...copy, modelNames } : gui;
}
