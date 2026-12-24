import {
  getClassMetadata, getDisplayAttribute, getEndsByClassId, getLinkedEnds,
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

/** The most attributes a table starts with: more do not fit beside each other. */
const MAX_FIELDS = 6;

/**
 * The columns a table shows for a class by default: those of `recordColumns` with its first attributes, and without the
 * number the server gives a record that something else tells apart. The rest can be added in the table's settings.
 */
export function defaultTableColumns(classId: string): AutoTableColumn[] {
  const columns = recordColumns(classId);
  const isField = ({ columnType }: AutoTableColumn) => columnType === 'field';
  const shown = columns.filter(isField)
    .filter(({ field }) => field.toLowerCase() !== 'id' || columns.length === 1).slice(0, MAX_FIELDS);
  return columns.filter((column) => !isField(column) || shown.includes(column));
}
