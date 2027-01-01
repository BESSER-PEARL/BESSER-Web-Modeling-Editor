/**
 * Where the pages name something of the class diagram. This is the only list of it: following a rename
 * (`followModel`), finding what is gone (`checkGuiModel`) and putting something else in its place (`GuiProblems`) all
 * walk through `mapReferences` with their own `Names`.
 */
import { getClassMetadata, getEndsByClassId } from '../diagram-helpers';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { resolveClassId } from './chartBinding';
import { FORMULA_NAME } from './columnEdits';
import { mapConditions } from './conditions';
import { endNamed, isRelation, relationsTo } from './recordRelations';
import { readList } from './traitValues';

/** Which setting of a component holds a reference: the entry of a list, and the key in that entry. */
export interface Place {
  setting: string;
  item?: number;
  key?: string;
  /** What the user calls the entry, or the input. */
  label?: string;
}

/** An attribute or an association end, or one of a related record ("customer.name"): by id, by name or by both. */
export interface FieldRef {
  id?: string;
  name?: string;
}

/** What to do with each reference: every function gives what the page should hold instead, or the same. */
export interface Names {
  source(reference: string, at: Place): string;
  field(classId: string, field: FieldRef, at: Place): FieldRef;
  /** `to`: the class the end leads to, as far as the page says. */
  end(classId: string, role: string, at: Place, to?: string): string;
  method(classId: string, method: string, at: Place): string;
  /** A value of the enumeration that `field` has as its type. */
  value(classId: string, field: string, value: string, at: Place): string;
}

/** Settings with a field that a component can do without. */
export const OPTIONAL_FIELDS = ['sort-field', 'title-field', 'subtitle-field', 'badge-field', 'image-field'];

// The two paths hold a field of a related record as text in a project that went through B-UML
const FIELDS = ['data-field', 'label-field', 'label-field-path', 'data-field-path', ...OPTIONAL_FIELDS];
const SERIES_FIELDS = ['label-field', 'data-field', 'labelField', 'dataField', 'features', 'values', 'label-field-path', 'data-field-path'];
const LAYER_FIELDS = ['latitudeField', 'longitudeField', 'labelField', 'weightField', 'geojsonField', 'valueField'];

type Settings = Record<string, any>;

export interface Context {
  /** The class of the page, when it shows one record. */
  recordClass?: unknown;
  /** The class of the form around the component. */
  formClass?: unknown;
  /** A button that runs a method: not every project has that among the attributes. */
  runsMethod?: boolean;
}

/** The choices of an input: text with commas, or a JSON list when one of them has a comma. */
export const readOptions = (stored: unknown): string[] => {
  const text = String(stored ?? '').trim();
  return (text.startsWith('[') ? readList(text).map(String) : text.split(',')).map((option) => option.trim()).filter(Boolean);
};
export const writeOptions = (options: string[]): string =>
  options.some((option) => option.includes(',')) ? JSON.stringify(options) : options.join(',');

/** What a text of names and ids separated by dots says now: the ends it follows, then a field. */
function mapPath(classId: string, field: string, at: Place, names: Names): string {
  return names.field(classId, { name: field }, at).name ?? field;
}

const mapFields = (classId: string, settings: Settings, keys: string[], at: (key: string) => Place, names: Names): Settings =>
  Object.fromEntries(keys.filter((key) => typeof settings[key] === 'string' && settings[key] !== '')
    .map((key) => [key, mapPath(classId, settings[key], at(key), names)]));

const mapFilter = (classId: string, filter: unknown, at: Place, names: Names): unknown => mapConditions(
  filter, (field) => mapPath(classId, field, at, names), (field, value) => names.value(classId, field, value, at));

/** The heading of a column that was made from the name of what it shows. */
const relabel = (label: unknown, before: unknown, after: unknown): object =>
  before !== after && label === readableLabel(String(before ?? '')) ? { label: readableLabel(String(after ?? '')) } : {};

/** A column of a table, or a field of a record. */
function mapColumn(classId: string, column: any, at: Place, names: Names): any {
  if (column.columnType === 'expression') {
    if (typeof column.expression !== 'string') return column;
    const expression = column.expression.replace(FORMULA_NAME, (name: string) => mapPath(classId, name, { ...at, key: 'expression' }, names));
    return { ...column, expression };
  }
  if (column.columnType === 'lookup') {
    if (!column.field && !column.lookupEntity) return column;
    const lookupEntity = column.lookupEntity && names.source(column.lookupEntity, { ...at, key: 'lookupEntity' });
    const field = names.end(classId, column.field ?? '', { ...at, key: 'field' }, lookupEntity);
    const target = endNamed(getEndsByClassId(classId), field)?.value ?? resolveClassId(lookupEntity);
    const shown = target && (column.lookupField || column.lookupFieldId)
      ? names.field(target, { id: column.lookupFieldId, name: column.lookupField }, { ...at, key: 'lookupField' }) : undefined;
    return {
      ...column, ...(field && { field }), ...(lookupEntity && { lookupEntity }), ...relabel(column.label, column.field, field),
      ...(shown && { lookupField: shown.name, ...(shown.id && { lookupFieldId: shown.id }) }),
    };
  }
  if (!column.field && !column.fieldId) return column;
  const { id, name } = names.field(classId, { id: column.fieldId, name: column.field }, { ...at, key: 'field' });
  return { ...column, field: name, ...(id && { fieldId: id }), ...relabel(column.label, column.field, name) };
}

function mapSource(settings: Settings, keys: string[], at: (key: string) => Place, names: Names): { changed: Settings; classId?: string } {
  const key = keys.find((name) => settings[name]);
  if (!key) return { changed: {} };
  const source = names.source(String(settings[key]), at(key));
  return { changed: { [key]: source }, classId: resolveClassId(source) };
}

function mapSeries(series: any, item: number, names: Names): any {
  const at = (key: string): Place => ({ setting: 'series', item, key });
  const { changed, classId } = mapSource(series, ['data-source', 'dataSource'], at, names);
  if (!classId) return { ...series, ...changed };
  return {
    ...series, ...changed, ...mapFields(classId, series, SERIES_FIELDS, at, names),
    // The rows of an endpoint have fields of their own
    ...(series.filter && !series['data-endpoint'] && { filter: mapFilter(classId, series.filter, at('filter'), names) }),
  };
}

function mapLayer(layer: any, item: number, names: Names): any {
  const at = (key: string): Place => ({ setting: 'map-layers', item, key });
  const { changed, classId } = mapSource(layer, ['dataSource'], at, names);
  return { ...layer, ...changed, ...(classId && mapFields(classId, layer, LAYER_FIELDS, at, names)) };
}

/** An input of a form: the field it fills in, and its own copy of the choices of an enumeration. */
function mapInput(attrs: Settings, classId: string, names: Names): Settings {
  // A file changed by hand can hold a number or true
  const before = String(attrs['data-field-name']);
  const { id, name } = names.field(classId, { id: attrs['data-field-id'], name: before }, { setting: 'data-field-name', label: attrs['data-label'] || before });
  const value = (text: string, setting: string) => text.replace(text.trim(), (one) => names.value(classId, id ?? before, one, { setting }));
  const options = attrs['data-options'] ? readOptions(attrs['data-options']) : [];
  const start = attrs['data-default-value'];
  return {
    ...(name !== before && { 'data-field-name': name }), ...(id && { 'data-field-id': id }),
    ...(attrs['data-label'] && name !== before && attrs['data-label'] === readableLabel(before) && { 'data-label': readableLabel(name ?? '') }),
    ...(options.length > 0 && keepAsStored('data-options', options, options.map((option) => value(option, 'data-options')))),
    // Several of the choices, with commas
    ...(typeof start === 'string' && start && { 'data-default-value': start.split(',').map((one) => value(one, 'data-default-value')).join(',') }),
  };
}

const isSame = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

const keepAsStored = (setting: string, before: string[], after: string[]): Settings =>
  isSame(before, after) ? {} : { [setting]: writeOptions(after) };

function mapAll(attrs: Settings, { recordClass, formClass, runsMethod }: Context, names: Names): Settings {
  const at = (setting: string): Place => ({ setting });
  if (attrs['data-field-name'] && formClass) {
    const classId = resolveClassId(String(formClass));
    return classId ? mapInput(attrs, classId, names) : {};
  }
  if (attrs['data-action-type'] === 'run-method' || runsMethod) {
    const { changed, classId } = mapSource(attrs, ['data-method-class'], at, names);
    // The settings of a button write "data-method-name", the default screens and the assistant "data-method"
    const setting = ['data-method-name', 'data-method'].find((name) => attrs[name]);
    return { ...changed, ...(classId && setting && { [setting]: names.method(classId, attrs[setting], at(setting)) }) };
  }
  const { changed, classId } = mapSource(attrs, ['data-source'], at, names);
  const recordClassId = recordClass ? resolveClassId(String(recordClass)) : undefined;
  const lists: Settings = {};
  if (classId) {
    (['columns', 'fields'] as const).forEach((setting) => {
      const columns = readList(attrs[setting]);
      if (columns.length > 0) lists[setting] = columns.map((column, item) => mapColumn(classId, column, { setting, item, label: column.label }, names));
    });
    if (attrs.filter && !attrs['data-endpoint']) lists.filter = mapFilter(classId, attrs.filter, at('filter'), names);
  }
  // Stored as text, and read as text by the settings panel
  const mapList = (setting: string, map: (entry: any, item: number, names: Names) => any): any[] => {
    const entries = readList(attrs[setting]);
    const mapped = entries.map((entry, item) => map(entry, item, names));
    if (!isSame(entries, mapped)) lists[setting] = JSON.stringify(mapped);
    return mapped;
  };
  const series = mapList('series', mapSeries);
  mapList('map-layers', mapLayer);
  // A chart has the classes of its records in its series
  const shown = classId ? [classId] : series.flatMap((one) => resolveClassId(one['data-source'] ?? one.dataSource) ?? []);
  return {
    ...changed, ...(classId && mapFields(classId, attrs, FIELDS, at, names)), ...lists,
    ...mapSource(attrs, ['data-entity-class'], at, names).changed,
    ...(attrs['context-end'] && recordClassId && shown.length > 0
      && { 'context-end': names.end(recordClassId, attrs['context-end'], at('context-end'), relatedClass(recordClassId, attrs['context-end'], shown)) }),
  };
}

/** The class that the relation leads to, of those a component shows; the first one when it leads to none. */
const relatedClass = (recordClassId: string, role: string, classIds: string[]): string =>
  classIds.find((classId) => relationsTo(recordClassId, classId).some((end) => isRelation(role, end))) ?? classIds[0];

/** The settings of a component whose references `names` changed, as they are stored. */
export const mapReferences = (attributes: Settings, context: Context, names: Names): Settings =>
  Object.fromEntries(Object.entries(mapAll(attributes, context, names)).filter(([setting, value]) => !isSame(value, attributes[setting])));

/** The attribute that a field names by its id or its name, also behind the ends it follows ("customer.name"). */
export function attributeAt(classId: string, field: string): ReturnType<typeof ownAttribute> {
  const own = ownAttribute(classId, field);
  const dot = field.indexOf('.');
  if (own || dot < 1) return own;
  const end = endNamed(getEndsByClassId(classId), field.slice(0, dot));
  return end && attributeAt(end.value, field.slice(dot + 1));
}

const ownAttribute = (classId: string, field: string) => {
  const attributes = getClassMetadata(classId)?.attributes ?? [];
  return attributes.find(({ id }) => id === field) ?? attributes.find(({ name }) => name === field);
};
