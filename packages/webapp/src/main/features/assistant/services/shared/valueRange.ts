/**
 * Optional value range (`minValue` / `maxValue`) of an int or float attribute,
 * as the assistant's converters and modifiers write it.
 *
 * The B-UML metamodel only accepts a range on int and float attributes, and
 * an int attribute only takes whole-number bounds, so a bound that does not
 * fit the attribute's type is dropped here rather than sent to the backend,
 * which would refuse the whole model.
 */

import { boundFitsType, isRangeType, parseRangeBound } from '@besser/wme';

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

const describeRow = (row: RangeRow): string => `'${String(row.name ?? '')}' (${row.attributeType})`;

/**
 * A bound read from a spec, by the rule of the inspector's Min / Max fields
 * (`@besser/wme`): a number that fits the type, or text those fields accept.
 * `undefined` when it is not usable.
 */
export function readBound(raw: unknown, type: string | undefined): number | undefined {
  if (typeof raw === 'number') return boundFitsType(raw, type) ? raw : undefined;
  if (typeof raw === 'string' && isRangeType(type)) return parseRangeBound(raw, type) ?? undefined;
  return undefined;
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
  if (min !== undefined && max !== undefined && min > max) {
    console.warn(`[valueRange] ${describeRow(row)}: minValue ${min} is above maxValue ${max}, range skipped.`);
    return;
  }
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
    console.warn(
      `[valueRange] ${describeRow(row)}: minValue ${row.minValue} is above maxValue ${row.maxValue}, change ignored.`,
    );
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
    if (readBound(bound, row.attributeType) === undefined) {
      console.warn(`[valueRange] ${describeRow(row)}: ${key} ${bound} does not fit the type, dropped.`);
      delete row[key];
    }
  }
}
