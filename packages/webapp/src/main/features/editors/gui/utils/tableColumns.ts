import {
  getClassMetadata, getDisplayAttribute, getEndsByClassId, getLinkedEnds, inheritedFirst,
} from '../diagram-helpers';
import type { EndMetadata } from './classBindingHelpers';
import { readableLabel } from './displayNames';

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
 * The columns a table shows for a class by default: what identifies a record first, then its other attributes and
 * the one record each relation leads to. The records of a to-many relation have a table on the record's page.
 */
export function defaultTableColumns(classId: string): AutoTableColumn[] {
  const classMetadata = getClassMetadata(classId);
  // A link is known by the two records it joins; roles are plural ("students"), so each is called by its class
  const linked = getLinkedEnds(classId);
  const sameClass = linked.length === 2 && linked[0].value === linked[1].value;
  const links = linked.map((end) =>
    lookupColumn(end, sameClass ? end.role : getClassMetadata(end.value)?.name || end.role));

  // An email labels a person in a list of choices, but reads oddly before the name in a table
  const display = links.length > 0 ? undefined : getDisplayAttribute(classMetadata);
  // The generated API never sends a password, so its column would stay empty
  const attributes = (classMetadata ? inheritedFirst(classMetadata) : []).filter(({ name }) => !/pass(word|wd)/i.test(name));
  const leading = attributes.filter((attribute) => attribute.id === display?.id && attribute.name !== 'email');
  const fields = [...leading, ...attributes.filter((attribute) => !leading.includes(attribute))]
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
