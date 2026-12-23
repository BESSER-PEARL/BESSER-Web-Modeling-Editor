import i18n from '@/main/shared/i18n';
import type { SeriesItem } from '../traits/registerSeriesManagerTrait';
import { getClassMetadata, getClassOptions, getDisplayAttribute, getEndsByClassId, getEnumerationValues } from '../diagram-helpers';
import { parseConditions } from './conditions';
import { readableLabel } from './displayNames';
import { FieldOption, getFieldOptions } from './fieldOptions';

export const DEFAULT_PALETTE = ['#00C49F', '#0088FE', '#FFBB28', '#FF8042', '#A569BD'];

/** One colour per slice or bar, by the rule of the generated app. Older projects keep the palette in their sample rows. */
export function paletteOf({ palette, color, data }: SeriesItem): string[] {
  if (palette?.length) return palette;
  const colors = (data ?? []).map((row) => row.color ?? row.fill);
  if (colors.length && colors.every(Boolean)) return colors as string[];
  return color ? [color, ...DEFAULT_PALETTE.filter((one) => one.toLowerCase() !== color.toLowerCase())] : DEFAULT_PALETTE;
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
export function describeBinding({ classId, label, data, aggregation, filter }: {
  classId?: string; label?: FieldOption; data?: FieldOption; aggregation?: string; filter?: string;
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
  ].filter(Boolean).join(' ');
}

const SAMPLE_VALUES = [40, 65, 85, 55, 75];

/** "Week" in the language of the browser, like the dates and as in the generated app. */
const weekName = (): string => {
  const name = new Intl.DisplayNames(undefined, { type: 'dateTimeField' }).of('weekOfYear') ?? 'week';
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** Labels as the generated app would write them, for the first records of a field. */
function sampleLabels(label?: FieldOption, groupBy?: string): string[] {
  const values = label && getEnumerationValues(label.type);
  if (values?.length) return values.map(readableLabel);
  if (/^bool(ean)?$/i.test(label?.type ?? '')) return [i18n.t('common.yes'), i18n.t('common.no')];
  if (isDateField(label)) {
    return SAMPLE_VALUES.map((_, index) => {
      if (groupBy === 'year') return `${2026 + index}`;
      if (groupBy === 'week') return `${weekName()} ${index + 2}, 2026`;
      const date = groupBy === 'month' ? new Date(2026, index, 1) : new Date(2026, 0, index + 5);
      return new Intl.DateTimeFormat(undefined, groupBy === 'month'
        ? { month: 'short', year: 'numeric' } : { dateStyle: 'medium' }).format(date);
    });
  }
  return SAMPLE_VALUES.map((_, index) => (label?.isNumeric ? `${index + 1}` : `${label?.label ?? text('category')} ${index + 1}`));
}

/**
 * The series as the canvas draws them: invented values under the real labels. Nothing of it is stored.
 * `chartAggregation` is the one setting an older line chart has for all its series.
 */
export function previewSeries(series: SeriesItem[], chartAggregation?: string): { series: SeriesItem[]; caption: string } {
  const bindings = series.map(seriesBinding);
  const drawn = series.map((one, index) => {
    const { classId, label } = bindings[index];
    const palette = paletteOf(one);
    if (!classId) return { ...one, data: one.data ?? [], palette };
    const values = one.data?.length ? one.data.map(({ value }) => value) : SAMPLE_VALUES;
    const names = sampleLabels(label, one['group-by']);
    return { ...one, palette, data: names.map((name, row) => ({ name, value: values[row % values.length] })) };
  });
  const connected = bindings
    .map((binding, index) => ({ ...binding, aggregation: series[index].aggregation || chartAggregation, filter: series[index].filter }))
    .filter(({ classId }) => classId);
  const caption = connected.length ? connected.map(describeBinding).join(' · ') : text('notConnected');
  return { series: drawn, caption: `${text('sample')} · ${caption}` };
}
