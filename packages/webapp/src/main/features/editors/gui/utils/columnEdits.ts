import { getClassMetadata, getDisplayAttribute, getEndsByClassId, getEnumerationValues } from '../diagram-helpers';
import type { AttributeMetadata, EndMetadata } from './classBindingHelpers';
import { readableLabel } from './displayNames';

export const COLUMN_FORMATS = ['auto', 'number', 'currency', 'percent', 'badge', 'link', 'image'] as const;
export type ColumnFormat = (typeof COLUMN_FORMATS)[number];

/** An entry of a table's `columns`. */
export interface TableColumn {
  label: string;
  columnType?: 'field' | 'lookup' | 'expression';
  /** Name of the attribute, or the role of the end a lookup follows. */
  field?: string;
  fieldId?: string;
  lookupEntity?: string;
  lookupField?: string;
  lookupFieldId?: string;
  expression?: string;
  format?: ColumnFormat;
}

/** The columns as they are stored: a list, or its JSON text in older projects. */
export function readColumns(stored: unknown): TableColumn[] {
  if (Array.isArray(stored)) return stored;
  if (typeof stored !== 'string' || !stored.trim().startsWith('[')) return [];
  try {
    return JSON.parse(stored);
  } catch {
    return [];
  }
}

export const columnAttribute = (column: TableColumn, classId: string): AttributeMetadata | undefined => {
  const attributes = getClassMetadata(classId)?.attributes ?? [];
  return attributes.find(({ id }) => id === column.fieldId) ?? attributes.find(({ name }) => name === column.field);
};

/** The end a lookup column follows. Older columns name only the class it leads to. */
export const columnEnd = (column: TableColumn, classId: string): EndMetadata | undefined => {
  const ends = getEndsByClassId(classId);
  return ends.find(({ role }) => role === column.field) ?? ends.find(({ value }) => value === column.lookupEntity);
};

/** The attribute whose value the column shows; undefined for a formula. */
export function shownAttribute(column: TableColumn, classId: string): AttributeMetadata | undefined {
  if (column.columnType === 'expression') return undefined;
  if (column.columnType !== 'lookup') return columnAttribute(column, classId);
  const end = columnEnd(column, classId);
  return end && columnAttribute({ label: '', field: column.lookupField, fieldId: column.lookupFieldId }, end.value);
}

/** The formats that suit what the column shows. */
export function formatsFor(column: TableColumn, classId: string): ColumnFormat[] {
  const attribute = shownAttribute(column, classId);
  if (attribute?.isNumeric || column.columnType === 'expression') return ['auto', 'number', 'currency', 'percent'];
  if (attribute?.isString) return ['auto', 'badge', 'link', 'image'];
  if (attribute && (/^bool(ean)?$/i.test(attribute.type) || getEnumerationValues(attribute.type))) return ['auto', 'badge'];
  return ['auto'];
}

/** Whether the heading was made here, and not typed by the user. */
const hasAutomaticLabel = ({ label, field = '' }: TableColumn): boolean =>
  !label || /^Column \d+$/.test(label) || label === field || label === readableLabel(field)
  || label === field.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

const clean = (column: TableColumn, classId: string): TableColumn => {
  const next = Object.fromEntries(Object.entries(column).filter(([, value]) => value !== undefined)) as unknown as TableColumn;
  if (next.format && !formatsFor(next, classId).includes(next.format)) delete next.format;
  return next;
};

/** The column showing another attribute of the table's class. */
export const withField = (column: TableColumn, attribute: AttributeMetadata | undefined, classId: string): TableColumn =>
  clean({
    label: attribute && hasAutomaticLabel(column) ? readableLabel(attribute.name) : column.label,
    columnType: 'field',
    field: attribute?.name ?? '',
    fieldId: attribute?.id,
    format: column.format,
  }, classId);

/** The column showing the record that this end leads to, by the attribute that names it. */
export function withPath(column: TableColumn, end: EndMetadata | undefined, classId: string): TableColumn {
  const display = end && getDisplayAttribute(getClassMetadata(end.value));
  return clean({
    label: end && hasAutomaticLabel(column) ? readableLabel(end.role) : column.label,
    columnType: 'lookup',
    field: end?.role ?? '',
    lookupEntity: end?.value,
    lookupField: display?.name ?? '',
    lookupFieldId: display?.id,
    format: column.format,
  }, classId);
}

export const withLookupField = (column: TableColumn, attribute: AttributeMetadata | undefined, classId: string): TableColumn =>
  clean({ ...column, lookupField: attribute?.name ?? '', lookupFieldId: attribute?.id }, classId);

/** The heading of a column until something is chosen for it. */
export const newColumnLabel = (index: number): string => `Column ${index + 1}`;

export const withType = (column: TableColumn, type: TableColumn['columnType'], classId: string, index: number): TableColumn =>
  clean({
    label: hasAutomaticLabel(column) ? newColumnLabel(index) : column.label,
    columnType: type,
    field: '',
    expression: type === 'expression' ? '' : undefined,
    format: column.format,
  }, classId);

/** What keeps a formula from giving a result: a name that is no number of the class, or how it is written. */
export function formulaProblem(formula: string, classId: string): { unknown: string } | 'syntax' | undefined {
  if (!formula.trim()) return undefined;
  const names = (getClassMetadata(classId)?.attributes ?? []).filter(({ isNumeric }) => isNumeric).map(({ name }) => name);
  const unknown = formula.match(/[\p{L}_][\p{L}\p{N}_]*/gu)?.find((name) => !names.includes(name));
  if (unknown) return { unknown };
  // Every number and name becomes "n"; what can be calculated then shrinks to a single "n"
  let rest = formula.replace(/[\p{L}_][\p{L}\p{N}_]*|\d+(\.\d+)?|\.\d+/gu, 'n').replace(/\s/g, '');
  for (let before = ''; before !== rest;) {
    before = rest;
    rest = rest.replace(/(^|[(+\-*/])[+-]n/, '$1n').replace(/\(n\)/, 'n').replace(/n[+\-*/]n/, 'n');
  }
  return rest === 'n' ? undefined : 'syntax';
}

/** Whether every column still shows something when the table is given this class. */
export const columnsFit = (columns: TableColumn[], classId: string): boolean =>
  columns.length > 0 && columns.every((column) =>
    column.columnType === 'expression' ? !formulaProblem(column.expression ?? '', classId) : shownAttribute(column, classId));
