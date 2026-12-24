import {
  findAgent, getAgentOptions, getClassMetadata, getClassOptions, getEndsByClassId, getFormFields, getMethodsByClassId,
} from '../diagram-helpers';
import { pageKey, routeKey } from '../navigation/pageLinks';
import { FORMULA_NAME } from './columnEdits';
import { namedFields } from './conditions';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { getFieldOptions } from './fieldOptions';
import { endNamed, isRelation, relationsTo } from './recordRelations';
import { readList } from './traitValues';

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
  missing: 'class' | 'field' | 'method' | 'relation' | 'page' | 'agent';
  /** Name of the field; empty when only its id was stored. */
  name: string;
  /** What the page still says of the lost class, where another class can take its place. */
  reference?: string;
  /** The setting that names what is lost, unless the component is nothing without it. */
  setting?: string;
  /** What the setting can name instead. */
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
  if (endNamed(ends, field) || ends.some((end) => end.value === field)) return true;
  const dot = field.indexOf('.');
  return dot > 0 && ends.some((end) => [end.role, end.value].includes(field.slice(0, dot)) && hasField(end.value, field.slice(dot + 1)));
}

type Finding = Pick<GuiProblem, 'missing' | 'name' | 'reference' | 'setting' | 'choices'>;

/** Settings with the id of an attribute that a component can do without. */
export const OPTIONAL_FIELDS = ['sort-field', 'title-field', 'subtitle-field', 'badge-field', 'image-field'];

/** What is missing from one source of records and the settings that name a field of it. */
function checkSource(source: unknown, fields: Record<string, unknown> = {}): Finding[] {
  if (!source) return [];
  const classId = classIdOf(source);
  if (!classId) return [{ missing: 'class', name: '', reference: String(source) }];
  return Object.entries(fields).filter(([, field]) => typeof field === 'string' && field !== '' && !hasField(classId, field))
    // Such a setting holds the id of the field, which says nothing to a reader
    .map(([setting]) => ({ missing: 'field', name: '', ...(OPTIONAL_FIELDS.includes(setting) && { setting }) }));
}

/** The fields that the conditions of a component name and its class does not have, as the records of the app call them. */
export function lostInFilter(source: unknown, filter: unknown): string[] {
  const classId = classIdOf(source);
  if (!classId) return [];
  // Every record has an id, also when the class does not say so
  const paths = ['id', ...getFieldOptions(classId).map(({ path }) => path)];
  return namedFields(filter)
    .filter((field) => !paths.includes(field) && !hasField(classId, field.replace(/_id$/, '')));
}

/** What a column of a table, or a field of a record, names that the class does not have; undefined when it has all. */
export function lostInColumn(source: unknown, column: any): string | undefined {
  const classId = classIdOf(source);
  if (!classId) return undefined;
  if (column.columnType === 'expression') {
    const names = ['id', ...getClassMetadata(classId)!.attributes.map(({ name }) => name)];
    return String(column.expression ?? '').match(FORMULA_NAME)?.find((name) => !names.includes(name));
  }
  const { label, field, fieldId, path, lookupEntity } = column;
  const references = [fieldId, path, String(field ?? '').replace(/^\+\s*/, ''), lookupEntity].filter(Boolean);
  // A new column names nothing yet
  return references.length === 0 || references.some((reference) => hasField(classId, reference)) ? undefined : label || field;
}

const checkFilter = (source: unknown, filter: unknown): Finding[] =>
  lostInFilter(source, filter).map((name) => ({ missing: 'field', name, setting: 'filter' }));

const checkColumns = (source: unknown, setting: string, columns: unknown): Finding[] =>
  readList(columns).map((column) => lostInColumn(source, column)).filter((name) => name !== undefined)
    .map((name) => ({ missing: 'field', name, setting }));

/** The settings that hold a field of a related record as text ("customer.name") once a project went through B-UML. */
const PATH_FIELDS = ['label-field-path', 'data-field-path'];

const LAYER_FIELDS = ['latitudeField', 'longitudeField', 'labelField', 'weightField', 'geojsonField', 'valueField'];

/** The layers of a map have a class and fields of their own. Another class cannot take the place of a lost one here. */
const checkLayers = (layers: unknown): Finding[] => readList(layers)
  .flatMap((layer) => checkSource(layer?.dataSource, Object.fromEntries(LAYER_FIELDS.map((name) => [name, layer[name]]))))
  .map(({ reference: _, ...finding }) => finding);

function checkSeries(series: any): Finding[] {
  const source = series['data-source'] ?? series.dataSource;
  return [
    ...checkSource(source, {
      'label-field': series['label-field'] ?? series.labelField, 'data-field': series['data-field'] ?? series.dataField,
      features: series.features, values: series.values, ...Object.fromEntries(PATH_FIELDS.map((name) => [name, series[name]])),
    }),
    // The rows of an endpoint have fields of their own
    ...(series['data-endpoint'] ? [] : checkFilter(source, series.filter)),
  ];
}

/** What a component names that is lost. Settings that cannot be read hide no problem of the other components. */
function findLost(component: any, check: () => Finding[]): Finding[] {
  try {
    return withoutRepeats(check());
  } catch (error) {
    console.error('[GUI check] The settings of a component could not be read:', component, error);
    return [];
  }
}

function checkComponent(component: any, formSource: unknown): Finding[] {
  const attrs = component.attributes ?? {};
  const source = attrs['data-source'];
  if (attrs['data-field-name'] && formSource) {
    const classId = classIdOf(formSource);
    const fieldName = String(attrs['data-field-name']);
    const isKnown = !classId || [attrs['data-field-id'], fieldName, fieldName.replace(/_id$/, '')]
      .some((reference) => reference && hasField(classId, reference))
      // A mandatory end that is not navigable, which only a form asks for
      || getFormFields(classId).some(({ name }) => name === fieldName);
    return isKnown ? [] : [{ missing: 'field', name: attrs['data-label'] || fieldName }];
  }
  if (attrs['data-action-type'] === 'run-method' || component['action-type'] === 'run-method') {
    // Another class has other methods: this is repaired in the settings of the button
    if (attrs['data-method-class'] && !classIdOf(attrs['data-method-class'])) return [{ missing: 'method', name: '' }];
    // The settings of a button write "data-method-name", the default screens and the assistant "data-method"
    const chosen = attrs['data-method-name'] ?? attrs['data-method'];
    if (!attrs['data-method-class'] || !chosen) return [];
    const isKnown = getMethodsByClassId(attrs['data-method-class']).some((method) => names(chosen, method));
    return isKnown ? [] : [{ missing: 'method', name: '' }];
  }
  return [
    ...checkSource(source, Object.fromEntries(['data-field', 'label-field', ...PATH_FIELDS, ...OPTIONAL_FIELDS].map((name) => [name, attrs[name]]))),
    ...checkLayers(attrs['map-layers']),
    ...(attrs['data-endpoint'] ? [] : checkFilter(source, attrs.filter)),
    ...checkSource(attrs['data-entity-class']),
    ...checkColumns(source, 'columns', attrs.columns),
    ...checkColumns(source, 'fields', attrs.fields),
    ...readList(attrs.series).flatMap(checkSeries),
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

/** A chat widget whose agent was deleted or renamed. */
function checkAgent({ 'agent-name': agent }: Record<string, any>): Finding[] {
  const choices = getAgentOptions();
  if (!agent || findAgent(agent, choices)) return [];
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
export function checkGuiModel(gui: { pages?: any[] } | undefined): GuiProblem[] {
  const hasClasses = getClassOptions().length > 0;
  const checkPages = pageCheck(gui?.pages ?? []);
  return (gui?.pages ?? []).flatMap((page) => {
    const found: GuiProblem[] = [];
    // One lost class is one problem of a page, however many parts of the page show it
    const isKnown = ({ reference }: Finding) => reference !== undefined && found.some((problem) => problem.reference === reference);
    const report = (component: any, findings: Finding[]) => findings.filter((finding) => !isKnown(finding)).forEach((finding) => found.push({
      pageId: page.id, page: page.name || page.id, isPage: !component, componentId: component?.attributes?.id,
      isWholePage: !component, widget: component ? titleOf(component) : '', ...finding,
    }));
    if (hasClasses) report(undefined, checkSource(page.record_class));
    const sources = new Set<unknown>();
    const visit = (component: any, formSource?: unknown) => {
      if (!component || typeof component !== 'object') return;
      const { 'data-source': source, series } = component.attributes ?? {};
      [source, ...readList(series).map((entry) => entry['data-source'])].filter(Boolean).forEach((shown) => sources.add(shown));
      const attrs = component.attributes ?? {};
      report(component, findLost(component, () => [
        ...(hasClasses ? [...checkComponent(component, formSource), ...checkRelation(attrs, page.record_class)] : []),
        ...checkPages(attrs), ...checkAgent(attrs),
      ]));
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
