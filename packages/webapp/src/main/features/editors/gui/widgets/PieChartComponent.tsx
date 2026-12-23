import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_PALETTE } from '../utils/chartBinding';
import { TOOLTIP_THEME } from './chartTheme';

interface PieDataItem {
  name: string;
  value: number;
  color?: string;
}

interface SeriesItem {
  name: string;
  palette?: string[];
  data: PieDataItem[];
}


interface PieChartComponentProps {
  title?: string;
  data?: PieDataItem[];
  series?: SeriesItem[];
  showLegend?: boolean;
  legendPosition?: 'top' | 'right' | 'bottom' | 'left';
  showLabels?: boolean;
  labelPosition?: 'inside' | 'outside';
  paddingAngle?: number;
}

const defaultData = [
  { name: 'Desktop', value: 45 },
  { name: 'Mobile', value: 35 },
  { name: 'Tablet', value: 15 },
  { name: 'Other', value: 5 },
];

// The share of a slice, in the middle of it, as in the generated app.
const renderInsideLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent }: any) => {
  if (percent < 0.04) return null;
  const radius = (innerRadius + outerRadius) / 2;
  const angle = (-midAngle * Math.PI) / 180;
  return (
    <text
      x={cx + radius * Math.cos(angle)}
      y={cy + radius * Math.sin(angle)}
      textAnchor="middle"
      dominantBaseline="central"
      style={{ fill: '#ffffff', stroke: 'rgba(15, 23, 42, 0.55)', strokeWidth: 3, paintOrder: 'stroke', fontSize: 13 }}
    >
      {`${(percent * 100).toFixed(0)}%`}
    </text>
  );
};

export const PieChartComponent: React.FC<PieChartComponentProps> = ({
  title = 'Pie Chart Title',
  data = defaultData,
  series,
  showLegend = true,
  legendPosition = 'right',
  showLabels = true,
  labelPosition = 'inside',
  paddingAngle = 0,
}) => {
  const { t } = useTranslation();
  const [Recharts, setRecharts] = useState<typeof import('recharts') | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('recharts').then((mod) => {
      if (!cancelled) setRecharts(mod);
    });
    return () => { cancelled = true; };
  }, []);

  // Memoize chart data derivation and color assignment to avoid recomputation on every render
  const chartData = useMemo(() => {
    let items: PieDataItem[] = data as PieDataItem[];
    if (Array.isArray(series)) {
      items = series.length > 0 ? (series[0].data as PieDataItem[]) : [];
    }
    const palette = series?.[0]?.palette ?? DEFAULT_PALETTE;
    return items.map((item, idx) => ({ ...item, color: palette[idx % palette.length] }));
  }, [data, series]);

  const isEmpty = !chartData || chartData.length === 0;

  if (!Recharts) {
    return (
      <div style={{ width: '100%', height: 400, display: 'flex', justifyContent: 'center', alignItems: 'center', color: '#888' }}>
        {t('editors.charts.loadingChart')}
      </div>
    );
  }

  const { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } = Recharts;

  return (
    <div style={{ width: '100%', height: 400, marginBottom: 20 }}>
      {title && <h3 style={{ textAlign: 'center', marginBottom: 10 }}>{title}</h3>}
      {isEmpty ? (
        <div style={{ textAlign: 'center', paddingTop: 160, color: '#888' }}>{t('editors.charts.noDataAvailable')}</div>
      ) : (
        <ResponsiveContainer width="100%" height={350}>
          <PieChart>
            <Pie
              data={chartData as any}
              cx="50%"
              cy="50%"
              labelLine={showLabels ? labelPosition === 'outside' : false}
              label={showLabels && (labelPosition === 'outside'
                ? ({ name, percent }: any) => `${name}: ${(percent * 100).toFixed(0)}%`
                : renderInsideLabel)}
              outerRadius="80%"
              fill="#8884d8"
              dataKey="value"
              paddingAngle={paddingAngle}
            >
              {(chartData as PieDataItem[]).map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip {...TOOLTIP_THEME} />
            {showLegend && (
              <Legend
                layout={legendPosition === 'left' || legendPosition === 'right' ? 'vertical' : 'horizontal'}
                verticalAlign={legendPosition === 'top' || legendPosition === 'bottom' ? legendPosition : 'middle'}
                align={legendPosition === 'left' || legendPosition === 'right' ? legendPosition : 'center'}
                formatter={(name: string) => <span style={{ color: 'var(--ds-text, #374151)' }}>{name}</span>}
              />
            )}
          </PieChart>
        </ResponsiveContainer>
      )}
    </div>
  );
};
