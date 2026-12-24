/**
 * Optional maximum length (`maxLength`) of a str attribute, as the assistant's
 * converters and modifiers write it.
 *
 * The B-UML metamodel only accepts a length on a str attribute, and only a
 * whole number of at least 1, so a length that does not fit is dropped here
 * rather than sent to the backend, which would refuse the whole model.
 */

import { isLengthType, parseMaxLength } from '@besser/wme';

/** A row that may carry a length: the fields read and written here. */
export type LengthRow = {
  attributeType?: string;
  maxLength?: number;
  [k: string]: unknown;
};

/** The length field of a spec or a modify_attribute change (`null`: not given). */
export type LengthSpec = { maxLength?: unknown };

const describeRow = (row: LengthRow): string => `'${String(row.name ?? '')}' (${row.attributeType})`;

/**
 * A length read from a spec, by the rule of the inspector's Maximum length
 * field (`@besser/wme`): a positive whole number, or text that field accepts.
 * `undefined` when it is not usable.
 */
export function readLength(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isSafeInteger(raw) && raw >= 1 ? raw : undefined;
  if (typeof raw === 'string') return parseMaxLength(raw) ?? undefined;
  return undefined;
}

/** Copy the length of a new attribute's spec onto its row, only when the row is a str attribute. */
export function applyMaxLength(row: LengthRow, spec: LengthSpec): void {
  const length = readLength(spec.maxLength);
  if (length === undefined) {
    if (spec.maxLength !== undefined && spec.maxLength !== null) {
      console.warn(`[maxLength] ${describeRow(row)}: maxLength ${String(spec.maxLength)} is not a whole number >= 1, skipped.`);
    }
    return;
  }
  if (!isLengthType(row.attributeType)) {
    console.warn(`[maxLength] ${describeRow(row)}: only str attributes have a maxLength, skipped.`);
    return;
  }
  row.maxLength = length;
}

/**
 * Apply the length of a modify_attribute change to an existing row (call it
 * after the change's type, if any, is on the row). A number sets the length and
 * 0 removes it; an absent or `null` field leaves it as it is (the agent sends
 * `null` for every field it does not change). A row whose type is no longer str
 * loses it.
 */
export function patchMaxLength(row: LengthRow, changes: LengthSpec): void {
  if (changes.maxLength === 0) delete row.maxLength;
  const length = readLength(changes.maxLength);
  if (length !== undefined && isLengthType(row.attributeType)) row.maxLength = length;
  dropUnfittingLength(row);
}

/** Drop the length a row cannot carry: any off a non-str type, or one that is not a whole number >= 1. */
export function dropUnfittingLength(row: LengthRow): void {
  if (row.maxLength === undefined) return;
  if (!isLengthType(row.attributeType) || readLength(row.maxLength) === undefined) {
    console.warn(`[maxLength] ${describeRow(row)}: maxLength ${row.maxLength} does not fit the type, dropped.`);
    delete row.maxLength;
  }
}
