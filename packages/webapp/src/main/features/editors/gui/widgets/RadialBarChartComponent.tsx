import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_PALETTE } from '../utils/chartBinding';
import { GRID_COLOR, TOOLTIP_THEME } from './chartTheme';

interface SeriesItem {
  name: string;
  palette?: string[];
  data: Array<{ name: string; value: number }>;
}

interface RadialBarChartComponentProps {
  title?: string;
  data?: Array<{ name: string; value: number; fill: string }>;
  series?: SeriesItem[];
  startAngle?: number;
  endAngle?: number;
}

const defaultData = [
  { name: 'Category A', value: 90, fill: '#00C49F' },
  { name: 'Category B', value: 70, fill: '#0088FE' },
  { name: 'Category C', value: 50, fill: '#FFBB28' },
  { name: 'Category D', value: 30, fill: '#FF8042' },
  { name: 'Category E', value: 15, fill: '#A569BD' },
];


export const RadialBarChartComponent: React.FC<RadialBarChartComponentProps> = ({
  title = 'Radial Bar Chart Title',
  data = defaultData,
  series,
  startAngle = 90,
  endAngle = 450,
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

  // Memoize chart data derivation to avoid recomputation on every render
  const chartData = useMemo(() => {
    if (!Array.isArray(series)) return data;
    const palette = series[0]?.palette ?? DEFAULT_PALETTE;
    return (series[0]?.data ?? []).map((row, idx) => ({ ...row, fill: palette[idx % palette.length] }));
  }, [data, series]);

  const isEmpty = !chartData || chartData.length === 0;

  if (!Recharts) {
    return (
      <div style={{ width: '100%', height: 400, display: 'flex', justifyContent: 'center', alignItems: 'center', color: '#888' }}>
        {t('editors.charts.loadingChart')}
      </div>
    );
  }

  const { RadialBarChart, RadialBar, Legend, Tooltip, ResponsiveContainer } = Recharts;

  return (
    <div style={{ width: '100%', height: 400, marginBottom: 20 }}>
      {title && <h3 style={{ textAlign: 'center', marginBottom: 10 }}>{title}</h3>}
      {isEmpty ? (
        <div style={{ textAlign: 'center', paddingTop: 160, color: '#888' }}>{t('editors.charts.noDataAvailable')}</div>
      ) : (
        <ResponsiveContainer width="100%" height={350}>
          <RadialBarChart
            cx="50%"
            cy="50%"
            innerRadius="30%"
            outerRadius="80%"
            data={chartData}
            startAngle={startAngle}
            endAngle={endAngle}
          >
            <RadialBar
              background={{ fill: GRID_COLOR }}
              dataKey="value"
            />
            <Legend
              verticalAlign="top"
              content={() => (
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 14, padding: 8, fontSize: 13 }}>
                  {chartData.map(({ name, fill }) => (
                    <span key={name} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 12, height: 12, backgroundColor: fill, borderRadius: 2 }} />
                      {name}
                    </span>
                  ))}
                </div>
              )}
            />
            <Tooltip {...TOOLTIP_THEME} />
          </RadialBarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
};
