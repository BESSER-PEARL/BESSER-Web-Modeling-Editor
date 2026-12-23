import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChartFrame, type LegendEntry, type PlotRef } from './ChartFrame';

interface ChartPreviewProps {
  title?: string;
  legend: LegendEntry[];
  legendPosition?: string;
  plotRef: PlotRef;
  height: number;
  loading: boolean;
  isEmpty: boolean;
  // Null until the width is known
  plot: React.ReactNode;
}

/** The frame of the generated app around a chart, or why there is no chart yet. */
export const ChartPreview: React.FC<ChartPreviewProps> = ({ loading, isEmpty, plot, legend, ...frame }) => {
  const { t } = useTranslation();
  const message = loading ? t('editors.charts.loadingChart') : isEmpty ? t('editors.charts.noDataAvailable') : undefined;
  return (
    <ChartFrame
      {...frame}
      legend={message ? [] : legend}
      plot={message ? <div style={{ textAlign: 'center', paddingTop: 140, color: 'var(--ds-muted, #888888)' }}>{message}</div> : plot}
    />
  );
};
