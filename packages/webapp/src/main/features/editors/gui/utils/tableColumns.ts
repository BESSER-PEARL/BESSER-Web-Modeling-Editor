import { parseMultiplicity } from '@besser/wme';
import {
  getClassMetadata, getDisplayAttribute, getEndsByClassId, getEnumAttributes, getLinkedEnds,
} from '../diagram-helpers';
import type { EndMetadata } from './classBindingHelpers';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { getShownAttributes } from './shownAttributes';

export interface AutoTableColumn {
  field: string;
  fieldId?: string;
  label: string;
  columnType: 'field' | 'lookup';
  lookupEntity?: string;
  lookupField?: string;
  lookupFieldId?: string;
  _expanded: boolean;
}

const lookupColumn = (end: EndMetadata, label: string): AutoTableColumn => {
  const display = getDisplayAttribute(getClassMetadata(end.value));
  return {
    field: end.role || end.value,
    label: readableLabel(label),
    columnType: 'lookup',
    lookupEntity: end.value,
    lookupField: display?.name || '',
    lookupFieldId: display?.id,
    _expanded: false,
  };
};

/**
 * Everything to show of one record: the two records a link joins, the attributes and the one record each relation leads
 * to. The records of a to-many relation have a table on the record's page.
 */
export function recordColumns(classId: string): AutoTableColumn[] {
  const classMetadata = getClassMetadata(classId);
  // A link is known by the two records it joins; roles are plural ("students"), so each is called by its class
  const linked = getLinkedEnds(classId);
  const sameClass = linked.length === 2 && linked[0].value === linked[1].value;
  const links = linked.map((end) =>
    lookupColumn(end, sameClass ? end.role : getClassMetadata(end.value)?.name || end.role));

  const fields = (classMetadata ? getShownAttributes(classMetadata) : [])
    .map((attribute): AutoTableColumn => ({
      field: attribute.name,
      fieldId: attribute.id,
      label: readableLabel(attribute.name),
      columnType: 'field',
      _expanded: false,
    }));

  const related = getEndsByClassId(classId)
    .filter((end) => !end.isMany && !linked.some(({ associationId }) => associationId === end.associationId))
    .map((end) => lookupColumn(end, end.role));
  return [...links, ...fields, ...related];
}

/** The most columns a table starts with: more do not fit beside each other on a laptop. */
const MAX_COLUMNS = 6;

/**
 * The columns a table shows for a class by default, up to six, in the order of `recordColumns`. They are taken by what
 * the class diagram says of them: the two records a link joins and what names the record; its declared key; what every
 * record has (a value of an enumeration, then a related record, then the other attributes); what may be missing (such a
 * value or a related record, then the other attributes). Without the number the server gives a record that something
 * else tells apart, and without the columns `isKnown` is true for, which the place of the table already says. The rest
 * can be added in the table's settings.
 */
export function defaultTableColumns(classId: string, isKnown = (_: AutoTableColumn) => false): AutoTableColumn[] {
  const columns = recordColumns(classId).filter((column) => !isKnown(column));
  const isField = ({ columnType }: AutoTableColumn) => columnType === 'field';
  const attributes = getClassMetadata(classId)?.attributes ?? [];
  const enumerations = getEnumAttributes(classId).map(({ id }) => id);
  const linked = getLinkedEnds(classId).map(({ role }) => role);
  const ends = getEndsByClassId(classId);
  const fields = columns.filter(isField).filter(({ field }) => field.toLowerCase() !== 'id' || columns.length === 1);
  const attributeOf = (column: AutoTableColumn) => attributes.find(({ id }) => id === column.fieldId);
  const mayBeEmpty = (column: AutoTableColumn): boolean => (isField(column)
    ? attributeOf(column)?.isOptional === true
    : Number(parseMultiplicity(ends.find(({ role }) => role === column.field)?.multiplicity ?? '1')?.min) === 0);
  const rank = (column: AutoTableColumn): number => {
    if (column === fields[0] || (!isField(column) && linked.includes(column.field))) return 0;
    if (isField(column) && attributeOf(column)?.isId) return 1;
    const isEnumeration = enumerations.includes(column.fieldId ?? '');
    if (mayBeEmpty(column)) return isField(column) && !isEnumeration ? 6 : 5;
    if (!isField(column)) return 3;
    return isEnumeration ? 2 : 4;
  };
  const shown: AutoTableColumn[] = [];
  [...columns].filter((column) => !isField(column) || fields.includes(column))
    .sort((a, b) => rank(a) - rank(b))
    .forEach((column) => {
      if (rank(column) === 0 || shown.length < MAX_COLUMNS) shown.push(column);
    });
  return columns.filter((column) => shown.includes(column));
}

/**
 * The default attribute columns of a class that a table with the columns `shown` lacks and has room for: a table that
 * shows as many columns as one starts with is offered no more.
 */
export function missingColumns(classId: string, shown: { field?: string; fieldId?: string }[]): AutoTableColumn[] {
  return defaultTableColumns(classId)
    .filter((column) => column.columnType === 'field' && !shown.some(({ field, fieldId }) => field === column.field || fieldId === column.fieldId))
    .slice(0, Math.max(0, MAX_COLUMNS - shown.length));
}
