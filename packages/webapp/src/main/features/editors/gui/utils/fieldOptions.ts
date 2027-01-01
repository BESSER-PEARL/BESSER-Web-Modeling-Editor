import { getClassMetadata, getElementNameById, getEndsByClassId } from '../diagram-helpers';
import type { AttributeMetadata, EndMetadata } from './classBindingHelpers';
import { readableLabel } from '../../../../shared/utils/displayNames';

/** An attribute a widget can use: of its class (inherited ones included) or of a record its class leads to. */
export interface FieldOption {
  /** What a chart stores: the attribute's id, behind the role for a related record ("customer.<id>"). */
  value: string;
  /** What a record of the generated app calls it, as a filter names it: "customer.full_name". */
  path: string;
  label: string;
  type: string;
  isNumeric: boolean;
}

const toOption = (attribute: AttributeMetadata, end?: EndMetadata): FieldOption => {
  const option = {
    value: attribute.id,
    path: attribute.name,
    label: readableLabel(attribute.name),
    type: attribute.type,
    isNumeric: attribute.isNumeric,
  };
  if (!end) return option;
  // An end without a role is called like its class, in lower case, in the generated app.
  const endName = end.role === getElementNameById(end.value) ? end.role.toLowerCase() : end.role;
  return {
    ...option,
    value: `${end.role}.${option.value}`,
    path: `${endName}.${option.path}`,
    label: `${readableLabel(end.role)} › ${option.label}`,
  };
};

/** The attributes of a class, then those of the classes it leads to. */
export function getFieldOptions(classId: string | undefined, { related = true } = {}): FieldOption[] {
  if (!classId) return [];
  const own = (getClassMetadata(classId)?.attributes ?? []).map((attribute) => toOption(attribute));
  if (!related) return own;
  return [
    ...own,
    ...getEndsByClassId(classId).flatMap((end) =>
      (getClassMetadata(end.value)?.attributes ?? []).map((attribute) => toOption(attribute, end))),
  ];
}
