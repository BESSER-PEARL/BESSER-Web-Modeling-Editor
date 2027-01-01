import React from 'react';
import type { DrawnSeries } from '../utils/chartBinding';
import { chartColors } from './chartColors';
import { useChartBox } from './ChartFrame';
import { LABEL_SIZE, labelsBelow } from './chartLabels';
import { ChartPreview } from './ChartPreview';
import { AXIS_COLOR, compactNumber, GRID_COLOR, hasFractions, TOOLTIP_THEME } from './chartTheme';
import { mergeSeries } from './mergeSeries';
import { useRecharts } from './useRecharts';

interface LineChartComponentProps {
  series: DrawnSeries[];
  title?: string;
  showGrid?: boolean;
  showLegend?: boolean;
  showTooltip?: boolean;
  lineWidth?: number;
  curveType?: 'linear' | 'monotone' | 'step' | 'stepBefore' | 'stepAfter';
  animate?: boolean;
}

/** Draws as LineChartComponent of the generated app. */
export const LineChartComponent: React.FC<LineChartComponentProps> = ({
  series,
  title,
  showGrid = true,
  showLegend = true,
  showTooltip = true,
  lineWidth = 2,
  curveType = 'monotone',
  animate = true,
}) => {
  const Recharts = useRecharts();
  const { ref, width, theme } = useChartBox();
  const { rows, labels } = mergeSeries(series, null);
  const colors = chartColors(series.length, series.map((s) => s.color), theme);
  const decimals = hasFractions(rows, series.map((_, index) => `value${index}`));

  const draw = ({ LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip }: typeof import('recharts')) => (
    <LineChart data={rows} width={width} height={320} margin={{ top: 8, right: 36, left: 0, bottom: 5 }}>
      {showGrid && <CartesianGrid strokeDasharray="3 3" stroke={GRID_COLOR} vertical={false} />}
      <XAxis dataKey="name" stroke={AXIS_COLOR} {...labelsBelow(labels, (width - 84) / Math.max(1, labels.length - 1), false)} />
      <YAxis stroke={AXIS_COLOR} width={48} tick={{ fontSize: LABEL_SIZE }} tickFormatter={compactNumber} allowDecimals={decimals} />
      {showTooltip && <Tooltip {...TOOLTIP_THEME} />}
      {series.map((s, index) => (
        <Line
          key={index}
          type={curveType}
          dataKey={`value${index}`}
          name={s.name}
          stroke={colors[index]}
          strokeWidth={lineWidth}
          connectNulls
          dot={{ r: 4, fill: colors[index], strokeWidth: 0 }}
          activeDot={{ r: 6 }}
          isAnimationActive={animate}
        />
      ))}
    </LineChart>
  );

  return (
    <ChartPreview
      title={title}
      legend={showLegend ? series.map((s, index) => ({ key: `${index}`, text: s.name, color: colors[index] })) : []}
      plotRef={ref}
      height={320}
      loading={!Recharts}
      isEmpty={rows.length === 0}
      plot={Recharts && width > 0 && draw(Recharts)}
    />
  );
};
