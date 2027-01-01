import {
  endId, findAgent, getAgentOptions, getClassMetadata, getClassOptions, getEndsByClassId, getEnumerationLiterals, getFormFields, getMethodsByClassId,
  withOneClassDiagram,
} from '../diagram-helpers';
import i18n from '@/main/shared/i18n';
import { pageKey, routeKey } from '../navigation/pageLinks';
import type { ModelNames } from '../../../../shared/types/project';
import { getBaseSnapshot, getPageVariants, openVariantId } from '../../../../shared/utils/buildWebAppVersions';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { resolveClassId } from './chartBinding';
import { getFieldOptions } from './fieldOptions';
import { isCalledOtherwise, isGoneEnd, nameOnPages, ownName, plainValue } from './modelNames';
import { endNamed, isRelation, relationsTo } from './recordRelations';
import { attributeAt, mapReferences, type Context, type FieldRef, type Names, type Place } from './references';
import { readList } from './traitValues';

/** A component, or a whole page, whose settings name something the class diagram or the project no longer has. */
export interface GuiProblem {
  pageId: string;
  page: string;
  /** The version for a user profile that has it, or null for Base, when the editor shows another version of the page. */
  version?: string | null;
  /** The page itself opens a record of the class; else it is one component of the page. */
  isPage: boolean;
  /** The page shows nothing but records of the lost class. */
  isWholePage: boolean;
  componentId?: string;
  /** What the user calls it: its title or its text. */
  widget: string;
  missing: 'class' | 'field' | 'method' | 'value' | 'relation' | 'page' | 'agent';
  /** What the user called it; empty when only its id is known. */
  name: string;
  /** The name or id that leads nowhere, as the setting has it. */
  lost?: string;
  /** What the pages call it. */
  called?: string;
  /** What it means has this name now, and gets it on the pages once they do not call something else so. */
  waitsFor?: string;
  /** The class it is lost from, for something that several components can name. */
  of?: string;
  /** Its own name, where `name` says more: "Email" for the column "Customer: Email". */
  ownName?: string;
  /** What the page still says of the lost class, where another class can take its place. */
  reference?: string;
  /** The setting that names what is lost, and which entry of it when it is a list. */
  setting?: string;
  item?: number;
  /** What the setting can name instead. */
  choices?: { value: string; label: string }[];
}

/** The class that a setting names by its id or, in imported projects, by its name. */
const classIdOf = (reference: unknown): string | undefined => resolveClassId(reference as string | undefined);

/** The same, without a class that got the name since the pages were written. */
function classOf(reference: string, known: ModelNames | undefined): string | undefined {
  const classId = resolveClassId(reference);
  return classId && classId !== reference && isCalledOtherwise(known, classId, reference) ? undefined : classId;
}

/** Whether `field` is an attribute or an association end of the class, or an attribute of a related one ("customer.name"). */
function hasField(classId: string, field: string): boolean {
  if (attributeAt(classId, field)) return true;
  const ends = getEndsByClassId(classId);
  if (endNamed(ends, field) || ends.some((end) => end.value === field)) return true;
  const dot = field.indexOf('.');
  return dot > 0 && ends.some((end) => end.value === field.slice(0, dot) && hasField(end.value, field.slice(dot + 1)));
}

type Finding = Pick<GuiProblem, 'missing' | 'name' | 'lost' | 'called' | 'waitsFor' | 'of' | 'ownName' | 'reference' | 'setting' | 'item' | 'choices'>;

type Named = { id: string; name: string };

/** The attributes and the association ends of a class. */
const fieldsOf = (classId: string): Named[] => [
  ...getClassMetadata(classId)?.attributes ?? [], ...getEndsByClassId(classId).map((end) => ({ id: endId(end), name: end.role }))];

/** A field that was chosen, as the pages call it: it can be one whose new name waits for this very choice. */
export function fieldOnPages(classId: string, field: string, known: ModelNames | undefined): string {
  const own = fieldsOf(classId).find(({ name }) => name === field);
  if (own) return nameOnPages(known, own);
  const [role, ...path] = field.split('.');
  const end = path.length > 0 && endNamed(getEndsByClassId(classId), role);
  return end ? `${fieldOnPages(classId, role, known)}.${fieldOnPages(end.value, path.join('.'), known)}` : field;
}

/** The name that what the pages call this has now. */
function fieldNow(classId: string, called: string, known: ModelNames | undefined): string {
  const own = fieldsOf(classId).find((one) => nameOnPages(known, one) === called);
  if (own) return own.name;
  const [role, ...path] = called.split('.');
  const end = path.length > 0 && getEndsByClassId(classId).find((one) => nameOnPages(known, { id: endId(one), name: one.role }) === role);
  return end ? `${end.role}.${fieldNow(end.value, path.join('.'), known)}` : called;
}

/** Collects what is gone among the references of a component; changes none. */
class Checker implements Names {
  readonly found: Finding[] = [];

  constructor(private readonly known: ModelNames | undefined) {}

  private lose({ setting, item, key }: Place, lost: string, finding: Omit<Finding, 'lost' | 'setting' | 'item'>): void {
    // The conditions of two series say the same
    const place = key === 'filter' ? { setting: key } : { setting, item };
    // One column is one problem, however many names of its formula are gone
    if (['columns', 'fields'].includes(setting) && this.found.some((other) => other.setting === setting && other.item === item)) return;
    this.found.push({ ...finding, ...place, lost });
  }

  /** The name of something that is gone, by the id a setting has of it. */
  private nameOf = (id: string): string => ownName(this.known?.names[id.slice(id.lastIndexOf('.') + 1)] ?? this.known?.names[id] ?? '');

  /** Whether the name is one that something else got since the pages were written. */
  private isTaken(all: Named[], name: string): boolean {
    const its = all.filter((one) => one.name === name);
    const isMeant = ({ id }: Named) => this.known?.names[id] !== undefined && nameOnPages(this.known, { id, name }) === name;
    // Another one can have been added with the name of one that lost it
    const isLost = all.some((one) => one.name !== name && isMeant(one));
    return its.length > 0 && !its.some(isMeant) && (isLost || its.every(({ id }) => isCalledOtherwise(this.known, id, name)));
  }

  private isTakenField(classId: string, name: string): boolean {
    const [role, ...path] = name.split('.');
    const end = path.length > 0 && endNamed(getEndsByClassId(classId), role);
    return this.isTaken(fieldsOf(classId), name)
      || Boolean(end && (this.isTakenField(classId, role) || this.isTakenField(end.value, path.join('.'))));
  }

  private fieldWaitsFor(classId: string, called: string): string | undefined {
    const now = fieldNow(classId, called, this.known);
    return now === called ? undefined : now;
  }

  source(reference: string, at: Place): string {
    if (classOf(reference, this.known) || at.key === 'lookupEntity') return reference;
    const name = this.known?.names[reference] ?? '';
    // Another class has other methods: this is repaired in the settings of the button
    if (at.setting === 'data-method-class') this.lose(at, reference, { missing: 'method', name: '' });
    // Nor can another class take the place of a lost one in a layer of a map
    else this.lose(at, reference, { missing: 'class', name, ...(at.setting !== 'map-layers' && { reference }) });
    return reference;
  }

  field(classId: string, field: FieldRef, at: Place): FieldRef {
    const { id, name = '' } = field;
    const isById = Boolean(id) && fieldsOf(classId).some((one) => one.id === id);
    if (isKnownField(classId, field, at) && (isById || !this.isTakenField(classId, name))) return field;
    const isOwn = ['columns', 'fields', 'sort-field'].includes(at.setting);
    const isFormula = at.key === 'expression';
    const options = getFieldOptions(classId, { related: !isOwn && !isFormula });
    const choices = at.setting === 'data-field-name'
      ? getFormFields(classId).map((one) => ({ value: one.name, label: one.label ?? readableLabel(one.name) }))
      : options.filter(({ isNumeric }) => !isFormula || isNumeric)
        .map(({ value, path, label }) => ({ value: isFormula || at.key === 'filter' || at.setting === 'filter' ? path : value, label }));
    const isShownByName = isFormula || at.key === 'filter' || at.setting === 'filter';
    const itsName = this.nameOf(id || name) || (isOwn ? name : '');
    const shown = at.key === 'lookupField' && at.label && itsName ? `${at.label}: ${readableLabel(itsName)}` : at.label || itsName;
    const called = this.nameOf(id || name) || name;
    this.lose(at, id || name, { missing: 'field', choices, of: classId, called, waitsFor: this.fieldWaitsFor(classId, called), ...(itsName && { ownName: readableLabel(itsName) }), name: isShownByName ? name : shown });
    return field;
  }

  end(classId: string, role: string, at: Place, to?: string): string {
    if (at.setting === 'context-end') {
      const relations = relationsTo(classId, to!);
      if (this.isTakenField(classId, role) || !relations.some((end) => isRelation(role, end))) {
        this.lose(at, role, { missing: 'relation', name: '', choices: relations.map((end) => ({ value: end.role, label: readableLabel(end.role) })) });
      }
      return role;
    }
    const ends = getEndsByClassId(classId);
    const sameClass = ends.filter(({ value }) => value === to);
    // The app follows the class when a column of an older project has no end of its name, which is only sure with one
    const isFound = !this.isTakenField(classId, role) && (endNamed(ends, role.replace(/^\+\s*/, '')) || ends.some(({ value }) => value === role)
      || (role ? sameClass.length === 1 && !isGoneEnd(this.known, role) : sameClass.length > 0));
    if (!isFound) {
      const waitsFor = this.fieldWaitsFor(classId, role);
      this.lose(at, role, { missing: 'field', of: classId, called: role, waitsFor, name: at.label || role, choices: ends.map((end) => ({ value: end.role, label: readableLabel(end.role) })) });
    }
    return role;
  }

  method(classId: string, method: string, at: Place): string {
    const methods = getMethodsByClassId(classId);
    if (this.isTaken(methods, method) || !methods.some(({ id, name }) => [id, name].includes(method))) {
      this.lose(at, method, { missing: 'method', name: this.nameOf(method), choices: methods.map(({ id, name }) => ({ value: id, label: readableLabel(name) })) });
    }
    return method;
  }

  value(classId: string, field: string, value: string, at: Place): string {
    const attribute = attributeAt(classId, field);
    const literals = attribute && getEnumerationLiterals(attribute.type);
    if (literals && (this.isTaken(literals, value) || !literals.some(({ name }) => plainValue(name) === plainValue(value)))) {
      const waitsFor = literals.find((one) => one.name !== value && nameOnPages(this.known, one) === value)?.name;
      this.lose(at, value, { missing: 'value', of: attribute!.type, called: value, waitsFor, name: value, choices: literals.map(({ name }) => ({ value: name, label: readableLabel(name) })) });
    }
    return value;
  }
}

function isKnownField(classId: string, { id, name = '' }: FieldRef, { setting, key }: Place): boolean {
  const attributes = getClassMetadata(classId)?.attributes ?? [];
  // Every record has an id, also when the class does not say so
  if (key === 'expression') return name === 'id' || attributes.some((attribute) => attribute.name === name);
  if (key === 'lookupField') return attributes.some((attribute) => attribute.id === id || attribute.name === name);
  const references = [id, name.replace(/^\+\s*/, '')].filter(Boolean) as string[];
  if (references.some((reference) => hasField(classId, reference))) return true;
  if (setting === 'filter' || key === 'filter') {
    return name === 'id' || getFieldOptions(classId).some(({ path }) => path === name) || hasField(classId, name.replace(/_id$/, ''));
  }
  return setting === 'data-field-name'
    // A mandatory end that is not navigable, which only a form asks for
    && (hasField(classId, name.replace(/_id$/, '')) || getFormFields(classId).some((field) => field.name === name));
}

/** What a component names of the class diagram and is lost. Settings that cannot be read hide no problem of the other components. */
function findLost(component: any, context: Context, known: ModelNames | undefined): Finding[] {
  const checker = new Checker(known);
  try {
    mapReferences(component.attributes ?? {}, { ...context, runsMethod: component['action-type'] === 'run-method' }, checker);
  } catch (error) {
    console.error('[GUI check] The settings of a component could not be read:', component, error);
  }
  return withoutRepeats(checker.found);
}

/** A chat widget whose agent was deleted or renamed. */
function checkAgent({ 'agent-name': agent }: Record<string, any>): Finding[] {
  if (!agent) return []; // most components: the agents are read from the stored project
  const choices = getAgentOptions();
  if (findAgent(agent, choices)) return [];
  return [{ missing: 'agent', name: agent, setting: 'agent-name', choices }];
}

/** The settings that name a page: what a click on a row, a link or a button opens, and where a form goes once saved. */
const PAGE_SETTINGS = ['row-screen', 'data-navigate-to', 'data-target-screen', 'data-success-screen'];

/** Finds the settings that name a page the project does not have, as the generator looks it up: by id, address or name. */
function pageCheck(pages: any[]): (attrs: Record<string, any>) => Finding[] {
  const known = new Set(pages.flatMap(({ id, name, route_path: route }) => [id, `page:${id}`, route, name].map(pageKey)));
  // A link whose page is gone still opens its address, when that is another page or a web address
  const opensAddress = (href: unknown) => {
    const route = routeKey(href);
    return route ? route === '/' || known.has(pageKey(route)) : Boolean(href);
  };
  return (attrs) => PAGE_SETTINGS
    .filter((setting) => pageKey(attrs[setting]) && attrs[setting] !== 'custom' && !known.has(pageKey(attrs[setting])))
    .filter((setting) => setting !== 'data-navigate-to' || !opensAddress(attrs.href))
    .map((setting) => {
      // A row opens a page that shows its record
      const classId = setting === 'row-screen' ? classIdOf(attrs['data-source']) : undefined;
      const fitting = pages.filter(({ record_class: recordClass }) => (classId ? classIdOf(recordClass) === classId : !recordClass));
      return { missing: 'page', name: '', setting, choices: fitting.map(({ id, name }) => ({ value: `page:${id}`, label: name || id })) };
    });
}

/** Two series, or a condition and a formula, can miss the same thing. */
const withoutRepeats = (findings: Finding[]): Finding[] =>
  [...new Map(findings.map((finding) => [JSON.stringify(finding), finding])).values()];

const textOf = (component: any): string =>
  (component.type === 'textnode' ? String(component.content ?? '') : (component.components ?? []).map(textOf).join('')).trim();

const titleOf = (component: any): string => {
  const attrs = component.attributes ?? {};
  return attrs['chart-title'] || attrs['metric-title'] || attrs['agent-title'] || attrs['data-button-label'] || attrs['data-label'] || textOf(component).slice(0, 40)
    // A link around a card is known by the card
    || (component.type === 'link' && (component.components ?? []).map(titleOf).find(Boolean)) || '';
};

/**
 * What the pages of a GUI (GrapesJS project data) name of classes, fields, relations and methods that its class diagram
 * does not have any more, and of pages and agents that were deleted. A setting that is still empty is not a problem of this kind.
 */
export const checkGuiModel = (gui: { pages?: any[]; modelNames?: ModelNames } | undefined): GuiProblem[] =>
  withOneClassDiagram(() => checkPagesOf(gui));

function checkPagesOf(gui: { pages?: any[]; modelNames?: ModelNames } | undefined): GuiProblem[] {
  const hasClasses = getClassOptions().length > 0;
  const checkPages = pageCheck(gui?.pages ?? []);
  const problems = (gui?.pages ?? []).flatMap((page) => [page, ...closedVersions(page)]).flatMap((page): GuiProblem[] => {
    const found: GuiProblem[] = [];
    // One lost class is one problem of a page, however many parts of the page show it
    const isKnown = ({ reference }: Finding) => reference !== undefined && found.some((problem) => problem.reference === reference);
    const report = (component: any, findings: Finding[]) => findings.filter((finding) => !isKnown(finding)).forEach((finding) => found.push({
      pageId: page.id, page: page.name || page.id, ...(page.version !== undefined && { version: page.version }), isPage: !component, componentId: component?.attributes?.id,
      isWholePage: !component, widget: component ? titleOf(component) : '', ...finding,
    }));
    if (hasClasses && page.version === undefined && page.record_class && !classOf(String(page.record_class), gui?.modelNames)) {
      const reference = String(page.record_class);
      report(undefined, [{ missing: 'class', name: gui?.modelNames?.names[reference] ?? '', reference }]);
    }
    const sources = new Set<unknown>();
    const visit = (component: any, formSource?: unknown) => {
      if (!component || typeof component !== 'object') return;
      const { 'data-source': source, series } = component.attributes ?? {};
      [source, ...readList(series).map((entry) => entry['data-source'])].filter(Boolean).forEach((shown) => sources.add(shown));
      const attrs = component.attributes ?? {};
      report(component, [
        ...(hasClasses ? findLost(component, { formClass: formSource, recordClass: page.record_class }, gui?.modelNames) : []),
        ...withoutRepeats([...checkPages(attrs), ...checkAgent(attrs)]),
      ]);
      const isForm = component.tagName === 'form' || component.attributes?.['data-gui-type'] === 'Form';
      (Array.isArray(component.components) ? component.components : [])
        .forEach((child: any) => visit(child, isForm ? component.attributes?.['data-source'] : formSource));
    };
    (page.frames ?? []).forEach((frame: any) => visit(frame.component));
    return found.map((problem) => ({
      ...problem,
      isWholePage: page.version === undefined && (problem.isPage || (problem.reference !== undefined && [...sources].every((shown) => shown === problem.reference))),
    }));
  });
  // Repairing what keeps a new name from the pages repairs these too
  return problems.filter(({ missing, waitsFor }) => !waitsFor || !problems.some((other) => other.missing === missing && other.called === waitsFor));
}

/** The versions of a page that the editor does not show, which a generated app can have, as pages. */
function closedVersions(page: any): any[] {
  const open = openVariantId(page);
  const versions = [
    ...(open ? [{ id: null, name: i18n.t('topbar.baseGuiPage'), snapshot: getBaseSnapshot(page) }] : []),
    ...getPageVariants(page).filter(({ id }) => id !== open).map(({ id, profileName, snapshot }) => ({ id, name: profileName, snapshot })),
  ];
  return versions.filter(({ snapshot }) => Array.isArray(snapshot?.components)).map(({ id, name, snapshot }) => ({
    ...page, version: id, name: `${page.name || page.id} (${name})`, frames: [{ component: { type: 'wrapper', components: snapshot!.components } }],
  }));
}
