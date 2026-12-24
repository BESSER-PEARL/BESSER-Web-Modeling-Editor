import type { Component, Editor } from 'grapesjs';
import { descendants } from './defaultScreens';
import { getClassMetadata, getEndsByClassId } from './diagram-helpers';
import { parseSeries } from './traits/registerSeriesManagerTrait';
import { resolveClassId } from './utils/chartBinding';
import type { AttributeMetadata } from './utils/classBindingHelpers';
import { FORMULA_NAME } from './utils/columnEdits';
import { storeSetting } from './utils/componentSettings';
import { formatConditions, parseConditions } from './utils/conditions';
import { readableLabel } from '../../../shared/utils/displayNames';
import { endNamed } from './utils/recordRelations';
import { readList } from './utils/traitValues';

/** The names that attributes had when the pages were last open, by the id of the attribute. */
type FormerNames = Map<string, Set<string>>;

// The two paths hold a field of a related record ("customer.name") in a project that went through B-UML
const FIELD_SETTINGS = [
  'data-field', 'label-field', 'label-field-path', 'data-field-path', 'sort-field', 'title-field', 'subtitle-field', 'badge-field', 'image-field',
];

const attributeOf = (classId: unknown, id: unknown, name: unknown): AttributeMetadata | undefined => {
  const attributes = typeof classId === 'string' ? getClassMetadata(classId)?.attributes ?? [] : [];
  return attributes.find((attribute) => attribute.id === id) ?? attributes.find((attribute) => attribute.name === name);
};

/** Columns, record fields and form fields have the id of their attribute beside its name; formulas and conditions the name only. */
function formerNames(components: Component[]): FormerNames {
  const former: FormerNames = new Map();
  const add = (id: unknown, name: unknown) => {
    if (typeof id === 'string' && id && typeof name === 'string' && name) former.set(id, (former.get(id) ?? new Set()).add(name));
  };
  components.forEach((component) => {
    const { columns, fields, 'data-field-id': id, 'data-field-name': name } = component.getAttributes();
    add(id, name);
    [...readList(columns), ...readList(fields)].forEach((item) => {
      add(item?.fieldId, item?.field);
      add(item?.lookupFieldId, item?.lookupField);
    });
  });
  return former;
}

/** What `name` ("price", "customer.name", or an end) is called now. An id or an unknown name stays. */
function nameNow(classId: unknown, name: unknown, former: FormerNames): any {
  if (typeof classId !== 'string' || typeof name !== 'string' || !name) return name;
  const attributes = getClassMetadata(classId)?.attributes ?? [];
  const renamed = attributes.find(({ id }) => former.get(id)?.has(name));
  if (renamed) return renamed.name;
  if (attributes.some((attribute) => [attribute.id, attribute.name].includes(name))) return name;
  const [role, ...path] = name.split('.');
  const end = endNamed(getEndsByClassId(classId), role);
  if (!end) return name;
  return [end.role, ...(path.length > 0 ? [nameNow(end.value, path.join('.'), former)] : [])].join('.');
}

function filterNow(classId: unknown, filter: unknown, former: FormerNames): unknown {
  const conditions = parseConditions(filter);
  // "a > 1 or b > 2", or text that is no condition: it stays as it was written
  if (!conditions) return filter;
  const renamed = conditions.map((condition) => ({ ...condition, field: nameNow(classId, condition.field, former) }));
  return JSON.stringify(renamed) === JSON.stringify(conditions) ? filter : formatConditions(renamed);
}

/** A column or a field of a record with the id of its attribute, and with the name it has now. */
function followed(item: any, classId: unknown, former: FormerNames): any {
  if (item?.columnType === 'lookup') {
    const shown = attributeOf(item.lookupEntity, item.lookupFieldId, item.lookupField);
    return { ...item, field: nameNow(classId, item.field, former), ...(shown && { lookupField: shown.name, lookupFieldId: shown.id }) };
  }
  if (item?.columnType === 'expression') {
    if (typeof item.expression !== 'string') return item;
    return { ...item, expression: item.expression.replace(FORMULA_NAME, (name: string) => nameNow(classId, name, former)) };
  }
  const attribute = attributeOf(classId, item?.fieldId, item?.field);
  if (!attribute) return item;
  // A label that the user wrote stays
  const label = item.label === readableLabel(String(item.field ?? '')) ? { label: readableLabel(attribute.name) } : {};
  return { ...item, field: attribute.name, fieldId: attribute.id, ...label };
}

function followList(component: Component, key: 'columns' | 'fields', former: FormerNames): void {
  const { 'data-source': classId, [key]: stored } = component.getAttributes();
  const items = readList(stored);
  if (items.length === 0) return;
  const updated = items.map((item) => followed(item, classId, former));
  if (JSON.stringify(updated) !== JSON.stringify(stored)) storeSetting(component, key, updated);
}

function followSettings(component: Component, recordClass: unknown, former: FormerNames): void {
  const { series, ...attributes } = component.getAttributes();
  const follow = (settings: Record<string, any>) => {
    const classId = resolveClassId(settings['data-source']);
    const updated = Object.fromEntries(FIELD_SETTINGS.filter((name) => settings[name])
      .map((name) => [name, nameNow(classId, settings[name], former)]));
    // The rows of an endpoint have fields of their own
    if (!settings.filter || settings['data-endpoint']) return updated;
    return { ...updated, filter: filterNow(classId, settings.filter, former) };
  };
  const updated: Record<string, unknown> = follow(attributes);
  if (attributes['context-end']) updated['context-end'] = nameNow(recordClass, attributes['context-end'], former);
  Object.entries(updated).filter(([name, value]) => value !== attributes[name]).forEach(([name, value]) => storeSetting(component, name, value));

  const entries = parseSeries(series) as Record<string, any>[];
  const updatedEntries = entries.map((entry) => ({ ...entry, ...follow(entry) }));
  if (JSON.stringify(updatedEntries) !== JSON.stringify(entries)) storeSetting(component, 'series', JSON.stringify(updatedEntries));
}

function followField(input: Component, classId: unknown, former: FormerNames): void {
  const { 'data-field-id': id, 'data-field-name': name } = input.getAttributes();
  const attribute = attributeOf(classId, id, name);
  const nowNamed = attribute?.name ?? nameNow(classId, name, former);
  if (attribute?.id === id && nowNamed === name) return;
  input.addAttributes({ ...(attribute && { 'data-field-id': attribute.id }), 'data-field-name': nowNamed });
  input.set('field-name' as any, nowNamed);
}

/**
 * Give what the pages show of a class the names of the class diagram now, and table columns, record fields and form
 * fields the id of their attribute. Older projects stored the name only, and lost the column when the attribute was renamed.
 */
export function followRenames(editor: Editor): void {
  const pages = editor.Pages.getAll().map((page) => ({ page, components: descendants(page.getMainComponent()) }));
  const former = formerNames(pages.flatMap(({ components }) => components));
  // Upkeep, not an edit of the user: keep it off the undo stack
  editor.UndoManager.skip(() => pages.forEach(({ page, components }) => components.forEach((component) => {
    followList(component, 'columns', former);
    followList(component, 'fields', former);
    followSettings(component, resolveClassId(page.get('record_class' as any) as string), former);
    const { 'data-gui-type': type, 'data-source': classId } = component.getAttributes();
    if (type === 'Form' && classId) {
      descendants(component).filter((input) => input.getAttributes()['data-field-name']).forEach((input) => followField(input, classId, former));
    }
  })));
}
