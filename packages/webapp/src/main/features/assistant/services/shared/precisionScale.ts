/**
 * Optional `precision` (all digits) and `scale` (digits after the point) of a
 * float attribute, as the assistant's converters and modifiers write them.
 *
 * The B-UML metamodel only accepts them on a float attribute and only as a pair
 * that fits, so a pair that does not is dropped here rather than sent to the
 * backend, which would refuse the whole model.
 */

import { isPrecisionPair, isPrecisionType, parseScale } from '@besser/wme';

/** A row that may carry a precision and a scale: the fields read and written here. */
export type PrecisionRow = {
  attributeType?: string;
  precision?: number;
  scale?: number;
  [k: string]: unknown;
};

/** The two fields of a spec or a modify_attribute change (`null`: not given). */
export type PrecisionSpec = { precision?: unknown; scale?: unknown };

const warn = (row: PrecisionRow, { precision, scale }: PrecisionSpec, what: string): void =>
  console.warn(
    `[precisionScale] '${String(row.name ?? '')}' (${row.attributeType}): precision ${String(precision)}, scale ${String(scale)} ${what}.`,
  );

/** A number as given, or text the inspector's fields accept; NaN, which fits no pair, for other text. */
const read = (raw: unknown): unknown => {
  if (typeof raw !== 'string') return raw ?? undefined;
  const parsed = parseScale(raw);
  return parsed === null ? NaN : parsed;
};

/** Whether the row can carry this pair. */
const fits = (row: PrecisionRow, { precision, scale }: PrecisionSpec): boolean =>
  isPrecisionType(row.attributeType) && isPrecisionPair(precision, scale);

function write(row: PrecisionRow, { precision, scale }: PrecisionSpec): void {
  if (typeof precision === 'number') row.precision = precision;
  if (typeof scale === 'number') row.scale = scale;
}

/** Copy the precision and scale of a new attribute's spec onto its row, only when the row can carry them. */
export function applyPrecisionScale(row: PrecisionRow, spec: PrecisionSpec): void {
  const given = { precision: read(spec.precision), scale: read(spec.scale) };
  if (given.precision === undefined && given.scale === undefined) return;
  if (fits(row, given)) write(row, given);
  else warn(row, given, 'does not fit, skipped');
}

/**
 * Apply the precision and scale of a modify_attribute change to an existing row
 * (call it after the change's type, if any, is on the row). A number sets its
 * field, and a precision of 0 removes both, as 0 removes a maximum length; an
 * absent or `null` field leaves the row's own. A change that would leave a pair
 * that does not fit is ignored, and a row that is no longer a float loses both.
 */
export function patchPrecisionScale(row: PrecisionRow, changes: PrecisionSpec): void {
  const given = { precision: read(changes.precision), scale: read(changes.scale) };
  if (given.precision === 0) {
    delete row.precision;
    delete row.scale;
    return;
  }
  if (given.precision !== undefined || given.scale !== undefined) {
    const next = { precision: given.precision ?? row.precision, scale: given.scale ?? row.scale };
    if (fits(row, next)) write(row, next);
    else warn(row, next, 'does not fit, change ignored');
  }
  if ((row.precision ?? row.scale) !== undefined && !fits(row, row)) {
    warn(row, row, 'does not fit the type, dropped');
    delete row.precision;
    delete row.scale;
  }
}
