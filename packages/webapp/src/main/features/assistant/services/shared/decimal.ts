/**
 * Optional (`precision`, `scale`) pair of a float attribute, as the assistant's
 * converters and modifiers write it.
 *
 * The B-UML metamodel only accepts the pair on a float attribute: a precision
 * is a whole number of at least 1, a scale a whole number from 0 to the
 * precision, and a scale needs a precision (a precision alone means scale 0).
 * A pair that does not fit is dropped here rather than sent to the backend,
 * which would refuse the whole model.
 */

import { decimalFitsType, isDecimalType, parseDecimalPart } from '@besser/wme';

/** A row that may carry the pair: the fields read and written here. */
export type DecimalRow = {
  attributeType?: string;
  precision?: number;
  scale?: number;
  [k: string]: unknown;
};

/** The pair fields of a spec or a modify_attribute change (`null`: not given). */
export type DecimalSpec = { precision?: unknown; scale?: unknown };

type DecimalKey = 'precision' | 'scale';

const describeRow = (row: DecimalRow): string => `'${String(row.name ?? '')}' (${row.attributeType})`;

/**
 * A precision or scale read from a spec, by the rule of the inspector's
 * Precision and Scale fields (`@besser/wme`): a whole number in range, or text
 * those fields accept. `undefined` when it is not usable.
 */
export function readDecimalPart(raw: unknown, part: DecimalKey): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? (parseDecimalPart(String(raw), part) ?? undefined) : undefined;
  }
  if (typeof raw === 'string') return parseDecimalPart(raw, part) ?? undefined;
  return undefined;
}

/**
 * Copy the pair of a new attribute's spec onto its row, only when the row is a
 * float attribute and the pair fits (a scale needs a precision and stays within it).
 */
export function applyDecimal(row: DecimalRow, spec: DecimalSpec): void {
  const given = (value: unknown): boolean => value !== undefined && value !== null && value !== '';
  if (!given(spec.precision) && !given(spec.scale)) return;
  const precision = readDecimalPart(spec.precision, 'precision');
  const scale = readDecimalPart(spec.scale, 'scale');
  if ((given(spec.precision) && precision === undefined) || (given(spec.scale) && scale === undefined)) {
    console.warn(
      `[decimal] ${describeRow(row)}: precision ${String(spec.precision)} / scale ${String(spec.scale)} ` +
        'are not whole numbers (precision >= 1, scale >= 0), skipped.',
    );
    return;
  }
  if (!isDecimalType(row.attributeType)) {
    console.warn(`[decimal] ${describeRow(row)}: only float attributes have a precision and scale, skipped.`);
    return;
  }
  if (!decimalFitsType(precision, scale, row.attributeType)) {
    console.warn(
      `[decimal] ${describeRow(row)}: scale ${String(scale)} needs a precision of at least the scale, skipped.`,
    );
    return;
  }
  if (precision !== undefined) row.precision = precision;
  if (scale !== undefined) row.scale = scale;
}

/**
 * Apply the pair of a modify_attribute change to an existing row (call it after
 * the change's type, if any, is on the row). A number sets a part and 0 as the
 * precision removes the pair; an absent or `null` field leaves it as it is (the
 * agent sends `null` for every field it does not change). A row whose type is
 * no longer float, or whose pair no longer fits, loses it.
 */
export function patchDecimal(row: DecimalRow, changes: DecimalSpec): void {
  if (changes.precision === 0) {
    delete row.precision;
    delete row.scale;
  } else {
    const precision = readDecimalPart(changes.precision, 'precision');
    if (precision !== undefined && isDecimalType(row.attributeType)) row.precision = precision;
  }
  const scale = readDecimalPart(changes.scale, 'scale');
  if (scale !== undefined && isDecimalType(row.attributeType)) row.scale = scale;
  dropUnfittingDecimal(row);
}

/** Drop the pair a row cannot carry: any off a non-float type, a scale without a precision, or one out of range. */
export function dropUnfittingDecimal(row: DecimalRow): void {
  if (row.precision === undefined && row.scale === undefined) return;
  if (!decimalFitsType(row.precision, row.scale, row.attributeType)) {
    console.warn(
      `[decimal] ${describeRow(row)}: precision ${String(row.precision)} / scale ${String(row.scale)} ` +
        'do not fit the type, dropped.',
    );
    delete row.precision;
    delete row.scale;
  }
}
