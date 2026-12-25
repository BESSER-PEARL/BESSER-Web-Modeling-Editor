import { getModelNames } from '../diagram-helpers';
import type { ModelNames } from '../../../../shared/types/project';

/** "email" of "Customer.email". */
export const ownName = (name: string): string => name.slice(name.indexOf('.') + 1);

export const isEndId = (id: string): boolean => /:(source|target)$/.test(id);

/** Whether the pages knew an association end by this name that the class diagram does not have any more. */
export function isGoneEnd(known: ModelNames | undefined, role: string): boolean {
  const current = getModelNames();
  return Object.entries(known?.names ?? {}).some(([id, name]) => isEndId(id) && !(id in current) && ownName(name) === role);
}

/**
 * Whether the pages call something by another name than this one, which it has now: then this name on a page means what had
 * it before. A rename waits while that is so (`followModel`).
 */
export const isCalledOtherwise = (known: ModelNames | undefined, id: string, name: string): boolean =>
  known?.names[id] !== undefined && ownName(known.names[id]) !== name;

/** What the pages call something of the class diagram. */
export const nameOnPages = (known: ModelNames | undefined, { id, name }: { id: string; name: string }): string =>
  (known?.names[id] === undefined ? name : ownName(known.names[id]));

/** The value of an enumeration as people type it: "in progress" for IN_PROGRESS. */
export const plainValue = (value: string): string => value.toLowerCase().replace(/[\s_-]+/g, '');
