import React from 'react';
import type { DrawnSeries } from '../utils/chartBinding';
import { chartColors } from './chartColors';
import { useChartBox } from './ChartFrame';
import { ChartPreview } from './ChartPreview';
import { GRID_COLOR, TOOLTIP_THEME } from './chartTheme';
import { useRecharts } from './useRecharts';

interface RadialBarChartComponentProps {
  series: DrawnSeries[];
  title?: string;
  startAngle?: number;
  endAngle?: number;
}

const HEIGHT = 280;

/** Draws as RadialBarChartComponent of the generated app. */
export const RadialBarChartComponent: React.FC<RadialBarChartComponentProps> = ({ series, title, startAngle = 90, endAngle = 450 }) => {
  const Recharts = useRecharts();
  const { ref, width, theme } = useChartBox();
  const data = series[0]?.data ?? [];
  const colors = chartColors(data.length, series[0]?.palette ?? [], theme);
  const radius = Math.min(width, HEIGHT) / 2 - 8;

  const draw = ({ RadialBarChart, RadialBar, PolarAngleAxis, PolarRadiusAxis, Tooltip }: typeof import('recharts')) => (
    <RadialBarChart
      data={data.map((row, index) => ({ ...row, fill: colors[index] }))}
      width={width}
      height={HEIGHT}
      innerRadius={(radius * 30) / 80}
      outerRadius={radius}
      startAngle={startAngle}
      endAngle={endAngle}
    >
      <PolarAngleAxis type="number" tick={false} axisLine={false} />
      <PolarRadiusAxis type="category" dataKey="name" tick={false} axisLine={false} />
      <RadialBar background={{ fill: GRID_COLOR }} dataKey="value" name={series[0]?.name} />
      <Tooltip {...TOOLTIP_THEME} />
    </RadialBarChart>
  );

  return (
    <ChartPreview
      title={title}
      legend={data.map(({ name }, index) => ({ key: name, text: name, color: colors[index] }))}
      plotRef={ref}
      height={HEIGHT}
      loading={!Recharts}
      isEmpty={data.length === 0}
      plot={Recharts && width > 0 && draw(Recharts)}
    />
  );
};
