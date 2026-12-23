import i18n from '@/main/shared/i18n';

// How the records of a chart label or metric card are reduced to a number.
// None chosen: the data field is summed, or the records are counted without one.
// Factory so labels resolve in the current language each time it is called.
export const getAggregationOptions = () => [
  { value: '', label: i18n.t('editors.gui.traits.aggregationOptions.automatic') },
  { value: 'sum', label: i18n.t('editors.gui.traits.aggregationOptions.sum') },
  { value: 'avg', label: i18n.t('editors.gui.traits.aggregationOptions.avg') },
  { value: 'count', label: i18n.t('editors.gui.traits.aggregationOptions.count') },
  { value: 'min', label: i18n.t('editors.gui.traits.aggregationOptions.min') },
  { value: 'max', label: i18n.t('editors.gui.traits.aggregationOptions.max') },
  { value: 'median', label: i18n.t('editors.gui.traits.aggregationOptions.median') },
  { value: 'first', label: i18n.t('editors.gui.traits.aggregationOptions.first') },
  { value: 'last', label: i18n.t('editors.gui.traits.aggregationOptions.last') },
];
