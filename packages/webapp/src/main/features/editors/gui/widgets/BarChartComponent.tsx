import React from 'react';
import type { DrawnSeries } from '../utils/chartBinding';
import { chartColors } from './chartColors';
import { useChartBox } from './ChartFrame';
import { LABEL_SIZE, labelsBelow, labelsBeside } from './chartLabels';
import { ChartPreview } from './ChartPreview';
import { AXIS_COLOR, compactNumber, GRID_COLOR, hasFractions, SURFACE_COLOR, TOOLTIP_THEME } from './chartTheme';
import { mergeSeries } from './mergeSeries';
import { useRecharts } from './useRecharts';

interface BarChartComponentProps {
  series: DrawnSeries[];
  title?: string;
  showGrid?: boolean;
  showLegend?: boolean;
  barWidth?: number;
  orientation?: 'vertical' | 'horizontal';
  stacked?: boolean;
}

/** Draws as BarChartComponent of the generated app. */
export const BarChartComponent: React.FC<BarChartComponentProps> = ({
  series,
  title,
  showGrid = true,
  showLegend = true,
  barWidth = 30,
  orientation = 'vertical',
  stacked = false,
}) => {
  const Recharts = useRecharts();
  const { ref, width, theme } = useChartBox();
  const { rows, labels } = mergeSeries(series, 0);
  const colors = chartColors(series.length, series.map((s) => s.color), theme);
  const decimals = hasFractions(rows, series.map((_, index) => `value${index}`));

  const horizontal = orientation === 'horizontal';
  const height = horizontal ? Math.max(320, rows.length * 28 + 40) : 320;
  const band = Math.max(1, (horizontal ? height - 40 : width - 64) / Math.max(1, rows.length));
  const together = stacked ? 1 : series.length;

  const draw = ({ BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip }: typeof import('recharts')) => (
    <BarChart
      data={rows}
      width={width}
      height={height}
      margin={{ top: 5, right: 16, left: 0, bottom: 5 }}
      layout={horizontal ? 'vertical' : 'horizontal'}
      barSize={Math.max(2, Math.min(barWidth, Math.floor((band * 0.86) / together) - 2))}
      barGap={2}
    >
      {showGrid && <CartesianGrid strokeDasharray="3 3" stroke={GRID_COLOR} vertical={horizontal} horizontal={!horizontal} />}
      {horizontal
        ? <XAxis type="number" stroke={AXIS_COLOR} tick={{ fontSize: LABEL_SIZE }} tickFormatter={compactNumber} allowDecimals={decimals} />
        : <XAxis type="category" dataKey="name" stroke={AXIS_COLOR} {...labelsBelow(labels, band, true)} />}
      {horizontal
        ? <YAxis type="category" dataKey="name" stroke={AXIS_COLOR} {...labelsBeside(labels, width)} />
        : <YAxis type="number" stroke={AXIS_COLOR} width={48} tick={{ fontSize: LABEL_SIZE }} tickFormatter={compactNumber} allowDecimals={decimals} />}
      <Tooltip {...TOOLTIP_THEME} />
      {series.map((s, index) => (
        <Bar
          key={index}
          dataKey={`value${index}`}
          name={s.name}
          fill={colors[index]}
          radius={stacked ? undefined : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
          stroke={stacked ? SURFACE_COLOR : undefined}
          stackId={stacked ? 'stack' : undefined}
        />
      ))}
    </BarChart>
  );

  return (
    <ChartPreview
      title={title}
      legend={showLegend ? series.map((s, index) => ({ key: `${index}`, text: s.name, color: colors[index] })) : []}
      plotRef={ref}
      height={height}
      loading={!Recharts}
      isEmpty={rows.length === 0}
      plot={Recharts && width > 0 && draw(Recharts)}
    />
  );
};
