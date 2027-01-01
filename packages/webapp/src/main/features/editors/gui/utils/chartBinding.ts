import i18n from '@/main/shared/i18n';
import type { SeriesItem } from '../traits/registerSeriesManagerTrait';
import { getClassMetadata, getClassOptions, getDisplayAttribute, getEndsByClassId, getEnumerationValues } from '../diagram-helpers';
import { parseConditions } from './conditions';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { FieldOption, getFieldOptions } from './fieldOptions';

/**
 * What new charts and their slices were given before the theme decided on them, as it was written; the same list as in
 * BESSER (gui_processors/constants.py). The colour picker writes small letters, so only two of them can be either.
 */
const NEW_SERIES_COLORS = ['#3498db', '#4CAF50', '#8884d8', '#F39C12', '#00C49F', '#0088FE', '#FFBB28', '#FF8042', '#A569BD'];

/** A stored colour somebody chose. Undefined leaves it to the theme. */
export const chosenColor = (color?: string): string | undefined =>
  color && !NEW_SERIES_COLORS.includes(color) ? color : undefined;

/** The colour somebody chose for a series; `color-chosen` says it of one that new charts were given too. */
export const colorOf = (one: SeriesItem): string | undefined =>
  one['color-chosen'] ? one.color : chosenColor(one.color);

/** The chosen colours of the slices or bars of a chart, by the rule of the generated app. Older projects keep them in their sample rows. */
export function paletteOf(one: SeriesItem): string[] {
  if (one.palette?.length) return one.palette;
  const rows = (one.data ?? []).map((row) => row.color ?? row.fill);
  if (rows.every(Boolean) && rows.some(chosenColor)) return rows as string[];
  const color = colorOf(one);
  return color ? [color] : [];
}

/** The id of a class that is stored by id, or by name in an imported model. */
export const resolveClassId = (stored?: string): string | undefined =>
  stored ? getClassOptions().find(({ value, label }) => value === stored || label === stored)?.value : undefined;

/** The option a stored field stands for: its id, its name or path, or a relation, shown by the attribute that names its records. */
export function findField(options: FieldOption[], classId: string | undefined, stored?: string): FieldOption | undefined {
  if (!stored || !classId) return undefined;
  const direct = options.find(({ value, path }) => value === stored || path === stored);
  if (direct) return direct;
  const ends = getEndsByClassId(classId).filter((end) => end.role === stored || end.value === stored);
  const display = ends.length === 1 ? getDisplayAttribute(getClassMetadata(ends[0].value)) : undefined;
  return display && options.find(({ value }) => value === `${ends[0].role}.${display.id}`);
}

export const isDateField = (field?: FieldOption): boolean => /^date(time)?$/i.test(field?.type ?? '');

/** The class and the fields a series reads. */
export function seriesBinding(series: SeriesItem) {
  const classId = resolveClassId(series['data-source']);
  const options = getFieldOptions(classId);
  return {
    classId,
    options,
    label: findField(options, classId, series['label-field'] || series['label-field-path']),
    data: findField(options, classId, series['data-field'] || series['data-field-path']),
  };
}

const text = (key: string, values: Record<string, string> = {}) =>
  i18n.t(`editors.gui.preview.${key}`, { ...values, interpolation: { escapeValue: false } });

/** What a widget shows, in a sentence: "Order: Sum of Total by Status". */
export function describeBinding({ classId, label, data, aggregation, filter, relation }: {
  classId?: string; label?: FieldOption; data?: FieldOption; aggregation?: string; filter?: string;
  /** The stored "Which records" of a component on the page of a record. */
  relation?: string;
}): string {
  if (!classId) return text('notConnected');
  const what = data && aggregation !== 'count'
    ? text('fieldOf', { aggregation: i18n.t(`editors.gui.traits.aggregationOptions.${aggregation || 'sum'}`), field: data.label })
    : i18n.t('editors.gui.numberOfRecords');
  const conditions = parseConditions(filter ?? '')?.map(({ field, op, value }) => `${field} ${op} ${value}`).join(', ') ?? filter;
  return [
    `${getClassMetadata(classId)?.name}: ${what}`,
    label && text('by', { label: label.label }),
    conditions && text('where', { filter: conditions }),
    relation && `· ${text('related', { relation: readableLabel(relation).toLowerCase() })}`,
  ].filter(Boolean).join(' ');
}

const SAMPLE_VALUES = [40, 65, 85, 55, 75];

/** Labels as the generated app would write them, for the first records of a field. */
function sampleLabels(label?: FieldOption, groupBy?: string): string[] {
  const values = label && getEnumerationValues(label.type);
  if (values?.length) return values.map(readableLabel);
  if (/^bool(ean)?$/i.test(label?.type ?? '')) return [i18n.t('common.yes'), i18n.t('common.no')];
  if (isDateField(label)) {
    return SAMPLE_VALUES.map((_, index) => {
      if (groupBy === 'year') return `${2026 + index}`;
      if (groupBy === 'week') return `${text('week')} ${index + 2}, 2026`;
      const date = groupBy === 'month' ? new Date(2026, index, 1) : new Date(2026, 0, index + 5);
      return new Intl.DateTimeFormat(undefined, groupBy === 'month'
        ? { month: 'short', year: 'numeric' } : { dateStyle: 'medium' }).format(date);
    });
  }
  return SAMPLE_VALUES.map((_, index) => (label?.isNumeric ? `${index + 1}` : `${label?.label ?? text('category')} ${index + 1}`));
}

/** A series as a chart widget draws it: with the colours somebody chose, the theme has the others. */
export type DrawnSeries = Pick<SeriesItem, 'name' | 'color' | 'palette' | 'data'>;

/**
 * The series as the canvas draws them: invented values under the real labels. Nothing of it is stored.
 * `unnamed`: the only series has the name of a new one, so a legend would say nothing; the tooltip says what the numbers are.
 * `chartAggregation` is the one setting an older line chart has for all its series, `relation` the chart's "Which records".
 */
export function previewSeries(
  series: SeriesItem[], chartAggregation?: string, relation?: string,
): { series: DrawnSeries[]; caption: string; unnamed: boolean } {
  const bindings = series.map(seriesBinding);
  const unnamed = series.length === 1 && /^Series( \d+)?$/.test(series[0].name);
  const drawn = series.map((one, index) => {
    const { classId, label, data } = bindings[index];
    const name = unnamed ? data?.label ?? i18n.t('editors.gui.numberOfRecords') : one.name;
    const look = { name, color: colorOf(one), palette: paletteOf(one) };
    if (!classId) return { ...look, data: (one.data ?? []).map((row) => ({ name: row.name ?? row.subject ?? '', value: row.value })) };
    const values = one.data?.length ? one.data.map(({ value }) => value) : SAMPLE_VALUES;
    const names = sampleLabels(label, one['group-by']);
    return { ...look, data: names.map((name, row) => ({ name, value: values[row % values.length] })) };
  });
  const connected = bindings
    .map((binding, index) => ({
      ...binding, aggregation: series[index].aggregation || chartAggregation, filter: series[index].filter, relation,
    }))
    .filter(({ classId }) => classId);
  const caption = connected.length ? connected.map(describeBinding).join(' · ') : text('notConnected');
  return { series: drawn, unnamed, caption: `${text('sample')} · ${caption}` };
}
