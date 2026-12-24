/**
 * Type definitions and helper functions for class and attribute metadata
 * Used for data binding in charts and other data-driven components
 */

/**
 * Metadata for a class attribute
 */
export interface AttributeMetadata {
  id: string;
  name: string;
  type: string;
  isNumeric: boolean;
  isString: boolean;
  /** Identifies a record. */
  isId: boolean;
  /** Tells records apart for the people who use them (an order number). */
  isExternalId: boolean;
  /** May be left empty. */
  isOptional: boolean;
  /** As typed in the class diagram; undefined without one. */
  defaultValue?: unknown;
}

/**
 * An association end that can be followed from a class. `value` is the class it leads to, `label` its role.
 */
export interface EndMetadata {
  value: string;
  label: string;
  /** The association (edge) it belongs to; both ends of a class linked to itself share it. */
  associationId: string;
  /** What a GUI stores to name the end (`field` of a lookup column, `context-end`): its role, or without one
   *  the name of the class it leads to; several ends that lead there have the names of the generated app. */
  role: string;
  /** As in the class diagram ("1", "0..*"); "1" when empty. */
  multiplicity: string;
  /** Whether it can lead to more than one record. */
  isMany: boolean;
}

/**
 * Metadata for a class including its attributes
 */
export interface ClassMetadata {
  id: string;
  name: string;
  /** The class's own, then the inherited ones. */
  attributes: AttributeMetadata[];
  /** Ids of the inherited ones, those of the topmost class first. */
  inheritedIds: string[];
}

/**
 * Check if a type is numeric (int, float, etc.)
 */
export function isNumericType(type: string): boolean {
  const numericTypes = ['int', 'float', 'double', 'decimal', 'number', 'long', 'short'];
  return numericTypes.includes(type.toLowerCase());
}

/**
 * Check if a type is string-based
 */
export function isStringType(type: string): boolean {
  const stringTypes = ['str', 'string', 'text', 'char', 'varchar'];
  return stringTypes.includes(type.toLowerCase());
}
