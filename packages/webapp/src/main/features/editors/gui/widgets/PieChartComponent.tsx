import React from 'react';
import type { DrawnSeries } from '../utils/chartBinding';
import { chartColors, inkOn } from './chartColors';
import { useChartBox } from './ChartFrame';
import { Label, textWidth, wrapLabel } from './chartLabels';
import { ChartPreview } from './ChartPreview';
import { SURFACE_COLOR, TEXT_COLOR, TOOLTIP_THEME } from './chartTheme';
import { useRecharts } from './useRecharts';

interface PieChartComponentProps {
  // A pie shows one series, the first
  series: DrawnSeries[];
  title?: string;
  showLegend?: boolean;
  legendPosition?: 'top' | 'right' | 'bottom' | 'left';
  showLabels?: boolean;
  labelPosition?: 'inside' | 'outside';
  paddingAngle?: number;
}

const HEIGHT = 280;

const percent = (share: number): string => `${(share * 100).toFixed(0)}%`;

/** Draws as PieChartComponent of the generated app. */
export const PieChartComponent: React.FC<PieChartComponentProps> = ({
  series,
  title,
  showLegend = true,
  legendPosition = 'bottom',
  showLabels = true,
  labelPosition = 'inside',
  paddingAngle = 0,
}) => {
  const Recharts = useRecharts();
  const { ref, width, theme } = useChartBox();
  const data = series[0]?.data ?? [];
  const colors = chartColors(data.length, series[0]?.palette ?? [], theme);

  const labelsOutside = showLabels && labelPosition === 'outside';
  // Beside the pie there may be no room for the names, which the legend has too.
  const widest = Math.max(0, ...data.map(({ name }) => textWidth(name)));
  const withNames = !showLegend || widest + 100 <= width / 2;
  const nameWidth = Math.min(widest, width * 0.25);
  const room = labelsOutside ? (withNames ? Math.max(32, nameWidth) : 32) + 26 : 0;
  const radius = Math.min(HEIGHT / 2 - (labelsOutside ? 24 : 8), width / 2 - room);

  const renderInsideLabel = ({ cx, cy, midAngle, outerRadius, percent: share, index }: any) => {
    if (share < 0.04) return null;
    const angle = (-midAngle * Math.PI) / 180;
    return (
      <Label
        x={cx + outerRadius * 0.68 * Math.cos(angle)}
        y={cy + outerRadius * 0.68 * Math.sin(angle)}
        color={inkOn(colors[index])}
        lines={[percent(share)]}
      />
    );
  };
  const renderOutsideLabel = ({ x, y, textAnchor, name, percent: share }: any) => (
    <Label x={x} y={y} anchor={textAnchor} color={TEXT_COLOR} lines={[...(withNames ? wrapLabel(name, nameWidth) : []), percent(share)]} />
  );

  const draw = ({ PieChart, Pie, Cell, Tooltip }: typeof import('recharts')) => (
    <PieChart width={width} height={HEIGHT}>
      <Pie
        data={data}
        dataKey="value"
        nameKey="name"
        outerRadius={radius}
        paddingAngle={paddingAngle}
        stroke={SURFACE_COLOR}
        strokeWidth={2}
        label={labelsOutside ? renderOutsideLabel : showLabels && renderInsideLabel}
        labelLine={labelsOutside && { stroke: 'var(--ds-muted, #666666)' }}
      >
        {data.map(({ name }, index) => <Cell key={name} fill={colors[index]} />)}
      </Pie>
      <Tooltip {...TOOLTIP_THEME} />
    </PieChart>
  );

  return (
    <ChartPreview
      title={title}
      legend={showLegend ? data.map(({ name }, index) => ({ key: name, text: name, color: colors[index] })) : []}
      legendPosition={legendPosition}
      plotRef={ref}
      height={HEIGHT}
      loading={!Recharts}
      isEmpty={data.length === 0}
      plot={Recharts && width > 0 && draw(Recharts)}
    />
  );
};
