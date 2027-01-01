import React from 'react';
import type { DrawnSeries } from '../utils/chartBinding';
import { chartColors } from './chartColors';
import { useChartBox } from './ChartFrame';
import { labelsAround } from './chartLabels';
import { ChartPreview } from './ChartPreview';
import { AXIS_COLOR, compactNumber, GRID_COLOR, hasFractions, TOOLTIP_THEME } from './chartTheme';
import { mergeSeries } from './mergeSeries';
import { useRecharts } from './useRecharts';

interface RadarChartComponentProps {
  series: DrawnSeries[];
  title?: string;
  showGrid?: boolean;
  showLegend?: boolean;
  showTooltip?: boolean;
  showRadiusAxis?: boolean;
}

/** Draws as RadarChartComponent of the generated app. */
export const RadarChartComponent: React.FC<RadarChartComponentProps> = ({
  series,
  title,
  showGrid = true,
  showLegend = true,
  showTooltip = true,
  showRadiusAxis = true,
}) => {
  const Recharts = useRecharts();
  const { ref, width, theme } = useChartBox();
  const { rows, labels } = mergeSeries(series, 0);
  const colors = chartColors(series.length, series.map((s) => s.color), theme);
  const decimals = hasFractions(rows, series.map((_, index) => `value${index}`));
  const { radius, tick } = labelsAround(labels, width, 320);

  const draw = ({ RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Tooltip }: typeof import('recharts')) => (
    <RadarChart data={rows} width={width} height={320} outerRadius={radius}>
      {showGrid && <PolarGrid stroke={GRID_COLOR} />}
      <PolarAngleAxis dataKey="name" stroke={GRID_COLOR} tick={tick} />
      {showRadiusAxis && <PolarRadiusAxis angle={90} axisLine={false} stroke={AXIS_COLOR} tick={{ fontSize: 11 }} tickFormatter={compactNumber} allowDecimals={decimals} />}
      {showTooltip && <Tooltip {...TOOLTIP_THEME} />}
      {series.map((s, index) => (
        <Radar
          key={index}
          name={s.name}
          dataKey={`value${index}`}
          stroke={colors[index]}
          fill={colors[index]}
          fillOpacity={0.3}
          dot={{ r: 3, fill: colors[index], fillOpacity: 1 }}
          strokeWidth={2}
        />
      ))}
    </RadarChart>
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
