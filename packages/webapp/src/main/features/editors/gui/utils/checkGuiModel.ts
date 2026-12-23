import {
  getClassMetadata, getClassOptions, getEndsByClassId, getFormFields, getMethodsByClassId,
} from '../diagram-helpers';
import { routeKey } from '../navigation/pageLinks';
import { readableLabel } from './displayNames';
import { isRelation, relationsTo } from './recordRelations';

/** A component, or a whole page, whose settings name something the class diagram or the project no longer has. */
export interface GuiProblem {
  pageId: string;
  page: string;
  /** The page itself opens a record of the class; else it is one component of the page. */
  isPage: boolean;
  /** The page shows nothing but records of the lost class. */
  isWholePage: boolean;
  componentId?: string;
  /** What the user calls it: its title or its text. */
  widget: string;
  missing: 'class' | 'field' | 'method' | 'relation' | 'page';
  /** Name of the field; empty when only its id was stored. */
  name: string;
  /** What the page still says of the lost class, where another class can take its place. */
  reference?: string;
  /** The setting that named a lost relation or page, and what it can name instead. */
  setting?: string;
  choices?: { value: string; label: string }[];
}

/** The class that a setting names by its id or, in imported projects, by its name. */
const classIdOf = (reference: unknown): string | undefined => {
  const options = getClassOptions();
  return (options.find(({ value }) => value === reference) ?? options.find(({ label }) => label === reference))?.value;
};

const names = (value: string, { id, name }: { id: string; name: string }): boolean => value === id || value === name;

/** Whether `field` is an attribute or an association end of the class, or an attribute of a related one ("customer.name"). */
function hasField(classId: string, field: string): boolean {
  if (getClassMetadata(classId)?.attributes.some((attribute) => names(field, attribute))) return true;
  const ends = getEndsByClassId(classId);
  if (ends.some((end) => [end.role, end.value, end.label].includes(field))) return true;
  const dot = field.indexOf('.');
  return dot > 0 && ends.some((end) => [end.role, end.value].includes(field.slice(0, dot)) && hasField(end.value, field.slice(dot + 1)));
}

const parsed = (value: unknown): any[] => {
  if (Array.isArray(value)) return value;
  try {
    const list = JSON.parse(String(value ?? '[]'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

type Finding = Pick<GuiProblem, 'missing' | 'name' | 'reference' | 'setting' | 'choices'>;

/** What is missing from one source of records and the fields read from it. */
function checkSource(source: unknown, fields: unknown[]): Finding[] {
  if (!source) return [];
  const classId = classIdOf(source);
  if (!classId) return [{ missing: 'class', name: '', reference: String(source) }];
  return fields.filter((field): field is string => typeof field === 'string' && field !== '' && !hasField(classId, field))
    // Such a setting holds the id of the field, which says nothing to a reader
    .map(() => ({ missing: 'field', name: '' }));
}

/** The columns of a table, or the fields of a record, that the class does not have. */
export function lostColumns(source: unknown, columns: any[]): any[] {
  const classId = classIdOf(source);
  if (!classId) return [];
  return columns
    .filter(({ columnType }) => columnType !== 'expression')
    .filter(({ field, fieldId, path, lookupEntity }) =>
      ![fieldId, path, String(field ?? '').replace(/^\+\s*/, ''), lookupEntity].some((reference) => reference && hasField(classId, reference)));
}

function checkComponent(component: any, formSource: unknown): Finding[] {
  const attrs = component.attributes ?? {};
  const source = attrs['data-source'];
  if (attrs['data-field-name'] && formSource) {
    const classId = classIdOf(formSource);
    const isKnown = !classId || [attrs['data-field-id'], attrs['data-field-name'], attrs['data-field-name'].replace(/_id$/, '')]
      .some((reference) => reference && hasField(classId, reference))
      // A mandatory end that is not navigable, which only a form asks for
      || getFormFields(classId).some(({ name }) => name === attrs['data-field-name']);
    return isKnown ? [] : [{ missing: 'field', name: attrs['data-label'] || attrs['data-field-name'] }];
  }
  if (attrs['data-action-type'] === 'run-method' || component['action-type'] === 'run-method') {
    // Another class has other methods: this is repaired in the settings of the button
    if (attrs['data-method-class'] && !classIdOf(attrs['data-method-class'])) return [{ missing: 'method', name: '' }];
    if (!attrs['data-method-class'] || !attrs['data-method']) return [];
    const isKnown = getMethodsByClassId(attrs['data-method-class']).some((method) => names(attrs['data-method'], method));
    return isKnown ? [] : [{ missing: 'method', name: '' }];
  }
  return [
    ...checkSource(source, [attrs['data-field'], attrs['label-field'], attrs['title-field'], attrs['sort-field']]),
    ...checkSource(attrs['data-entity-class'], []),
    ...lostColumns(source, [...parsed(attrs.columns), ...parsed(attrs.fields)])
      .map(({ label, field }): Finding => ({ missing: 'field', name: label || field || '' })),
    ...parsed(attrs.series).flatMap((series) => checkSource(series['data-source'] ?? series.dataSource, [
      series['label-field'] ?? series.labelField, series['data-field'] ?? series.dataField, series.features, series.values,
    ])),
  ];
}

/** The relation that keeps a component to the records of the open one: without it the component stays empty. */
function checkRelation(attrs: Record<string, any>, recordClass: unknown): Finding[] {
  const [stored, recordId, classId] = [attrs['context-end'], classIdOf(recordClass), classIdOf(attrs['data-source'])];
  if (!stored || !recordId || !classId) return [];
  const relations = relationsTo(recordId, classId);
  if (relations.some((end) => isRelation(stored, end))) return [];
  return [{
    missing: 'relation', name: '', setting: 'context-end',
    choices: relations.map(({ role }) => ({ value: role, label: readableLabel(role) })),
  }];
}

/** The settings that name a page: what a click on a row, a link or a button opens, and where a form goes once saved. */
const PAGE_SETTINGS = ['row-screen', 'data-navigate-to', 'data-target-screen', 'data-success-screen'];

const pageKey = (reference: unknown): string => String(reference ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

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

const textOf = (component: any): string =>
  (component.type === 'textnode' ? String(component.content ?? '') : (component.components ?? []).map(textOf).join('')).trim();

const titleOf = (component: any): string => {
  const attrs = component.attributes ?? {};
  return attrs['chart-title'] || attrs['metric-title'] || attrs['data-button-label'] || attrs['data-label'] || textOf(component).slice(0, 40)
    // A link around a card is known by the card
    || (component.type === 'link' && (component.components ?? []).map(titleOf).find(Boolean)) || '';
};

/**
 * What the pages of a GUI (GrapesJS project data) name of classes, fields, relations and methods that its class diagram
 * does not have any more, and of pages that were deleted. A setting that is still empty is not a problem of this kind.
 */
export function checkGuiModel(gui: { pages?: any[] } | undefined): GuiProblem[] {
  if (getClassOptions().length === 0) return [];
  const checkPages = pageCheck(gui?.pages ?? []);
  return (gui?.pages ?? []).flatMap((page) => {
    const found: GuiProblem[] = [];
    // One lost class is one problem of a page, however many parts of the page show it
    const isKnown = ({ reference }: Finding) => reference !== undefined && found.some((problem) => problem.reference === reference);
    const report = (component: any, findings: Finding[]) => findings.filter((finding) => !isKnown(finding)).forEach((finding) => found.push({
      pageId: page.id, page: page.name || page.id, isPage: !component, componentId: component?.attributes?.id,
      isWholePage: !component, widget: component ? titleOf(component) : '', ...finding,
    }));
    report(undefined, checkSource(page.record_class, []));
    const sources = new Set<unknown>();
    const visit = (component: any, formSource?: unknown) => {
      if (!component || typeof component !== 'object') return;
      const { 'data-source': source, series } = component.attributes ?? {};
      [source, ...parsed(series).map((entry) => entry['data-source'])].filter(Boolean).forEach((shown) => sources.add(shown));
      const attrs = component.attributes ?? {};
      report(component, [...checkComponent(component, formSource), ...checkRelation(attrs, page.record_class), ...checkPages(attrs)]);
      const isForm = component.tagName === 'form' || component.attributes?.['data-gui-type'] === 'Form';
      (Array.isArray(component.components) ? component.components : [])
        .forEach((child: any) => visit(child, isForm ? component.attributes?.['data-source'] : formSource));
    };
    (page.frames ?? []).forEach((frame: any) => visit(frame.component));
    return found.map((problem) => ({
      ...problem, isWholePage: problem.isPage || (problem.reference !== undefined && [...sources].every((shown) => shown === problem.reference)),
    }));
  });
}
