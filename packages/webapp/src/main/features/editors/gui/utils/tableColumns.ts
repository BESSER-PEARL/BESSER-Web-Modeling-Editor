import { getClassMetadata, getDisplayAttribute, getEndsByClassId } from '../diagram-helpers';
import { readableLabel } from '../../../../shared/utils/displayNames';

export interface AutoTableColumn {
  field: string;
  label: string;
  columnType: 'field' | 'lookup';
  lookupEntity?: string;
  lookupField?: string;
  _expanded: boolean;
}

/** The columns a table shows for a class by default: its attributes, then a lookup for each related class. */
export function defaultTableColumns(classId: string): AutoTableColumn[] {
  const fields = (getClassMetadata(classId)?.attributes ?? []).map((attribute): AutoTableColumn => ({
    field: attribute.name,
    label: readableLabel(attribute.name),
    columnType: 'field',
    _expanded: false,
  }));
  const lookups = getEndsByClassId(classId).map((end): AutoTableColumn => ({
    field: end.label || end.value,
    label: readableLabel(end.label || end.value),
    columnType: 'lookup',
    lookupEntity: end.value,
    lookupField: getDisplayAttribute(getClassMetadata(end.value))?.name || '',
    _expanded: false,
  }));
  return [...fields, ...lookups];
}
