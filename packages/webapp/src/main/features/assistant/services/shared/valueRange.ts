/**
 * Optional value range (`minValue` / `maxValue`) of an int or float attribute,
 * as the assistant's converters and modifiers write it.
 *
 * The B-UML metamodel only accepts a range on int and float attributes, and
 * an int attribute only takes whole-number bounds, so a bound that does not
 * fit the attribute's type is dropped here rather than sent to the backend,
 * which would refuse the whole model.
 */

/** A row that may carry a range: the fields read and written here. */
export type RangeRow = {
  attributeType?: string;
  minValue?: number;
  maxValue?: number;
  [k: string]: unknown;
};

/** The range fields of a spec or a modify_attribute change (`null`: not given). */
export type RangeSpec = { minValue?: unknown; maxValue?: unknown };

type RangeKey = 'minValue' | 'maxValue';
const RANGE_KEYS: RangeKey[] = ['minValue', 'maxValue'];

export const isRangeType = (type: string | undefined): boolean => type === 'int' || type === 'float';

/**
 * A bound read from a spec: a finite number (or a numeric string), whole for
 * an int attribute (`130.0` counts as 130). `undefined` when it is not usable.
 */
export function readBound(raw: unknown, type: string | undefined): number | undefined {
  if (!isRangeType(type)) return undefined;
  let value: number;
  if (typeof raw === 'number') value = raw;
  else if (typeof raw === 'string' && raw.trim() !== '') value = Number(raw);
  else return undefined;
  if (!Number.isFinite(value)) return undefined;
  if (type === 'int' && !Number.isInteger(value)) return undefined;
  return value;
}

/** Whether the row's own bounds contradict each other (min above max). */
const isInverted = (row: RangeRow): boolean =>
  typeof row.minValue === 'number' && typeof row.maxValue === 'number' && row.minValue > row.maxValue;

/**
 * Copy the range of a new attribute's spec onto its row, keeping only bounds
 * that fit the row's type and do not cross each other.
 */
export function applyValueRange(row: RangeRow, spec: RangeSpec): void {
  const min = readBound(spec.minValue, row.attributeType);
  const max = readBound(spec.maxValue, row.attributeType);
  if (min !== undefined && max !== undefined && min > max) return;
  if (min !== undefined) row.minValue = min;
  if (max !== undefined) row.maxValue = max;
}

/**
 * Apply the range of a modify_attribute change to an existing row (call it
 * after the change's type, if any, is on the row). A number sets a bound; an
 * absent or `null` field leaves it as it is (the agent sends `null` for every
 * field it does not change, as it does for `isId`). Bounds the row's type no
 * longer allows are dropped, and a change that would put the minimum above the
 * maximum is ignored.
 */
export function patchValueRange(row: RangeRow, changes: RangeSpec): void {
  const before = { minValue: row.minValue, maxValue: row.maxValue };
  for (const key of RANGE_KEYS) {
    const bound = readBound(changes[key], row.attributeType);
    if (bound !== undefined) row[key] = bound;
  }
  if (isInverted(row)) {
    for (const key of RANGE_KEYS) {
      if (before[key] === undefined) delete row[key];
      else row[key] = before[key];
    }
  }
  dropUnfittingBounds(row);
}

/** Drop the bounds the row's type cannot carry: all of them off int / float, a fractional one on int. */
export function dropUnfittingBounds(row: RangeRow): void {
  for (const key of RANGE_KEYS) {
    const bound = row[key];
    if (bound === undefined) continue;
    if (readBound(bound, row.attributeType) === undefined) delete row[key];
  }
}
