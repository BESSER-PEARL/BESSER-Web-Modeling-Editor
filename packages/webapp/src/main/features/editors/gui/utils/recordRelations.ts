import {
  getClassMetadata, getElementNameById, getEndsByClassId, getLinkedEnds, getScreenClasses, isKindOf, type ScreenClass,
} from '../diagram-helpers';
import type { EndMetadata } from './classBindingHelpers';
import { pluralize, readableLabel } from '../../../../shared/utils/displayNames';

const isLinkOver = (classId: string, end: EndMetadata): boolean =>
  getLinkedEnds(classId).some(({ associationId }) => associationId === end.associationId);

/** The relations that lead from a record of a class to records of another, or to the links that lead to those. */
export const relationsTo = (recordClassId: string, classId: string): EndMetadata[] =>
  getEndsByClassId(recordClassId).filter((end) =>
    isKindOf(classId, end.value) || isKindOf(end.value, classId) || isLinkOver(classId, end));

/**
 * The end that a stored name means. One without a role was stored under its class name, "Airport"; once a second
 * association leads there it is "airport", as in the generated app.
 */
export const endNamed = (ends: EndMetadata[], stored: string): EndMetadata | undefined =>
  ends.find(({ role }) => role === stored) ?? ends.find(({ role }) => role === stored.toLowerCase());

/** Whether a stored relation means this end, as the generator reads it: the role, else the class it leads to. */
export const isRelation = (stored: string, { role, value }: EndMetadata): boolean => {
  const className = getElementNameById(value) ?? '';
  return [role, value, className, className.toLowerCase()].includes(stored);
};

/** The class whose records describe the links of this relation, when they say something: the grade of an enrollment. */
export const linkClassOf = (end: EndMetadata): ScreenClass | undefined => getScreenClasses()
  .find(({ value, isLink }) => isLink && isLinkOver(value, end) && Boolean(getClassMetadata(value)?.attributes.length));

/** What the records at an end are called: its role, else the plural of their class. */
export const relationTitle = ({ role, value, isMany }: EndMetadata): string =>
  readableLabel(isMany && role.toLowerCase() === getElementNameById(value)?.toLowerCase() ? pluralize(role) : role);
