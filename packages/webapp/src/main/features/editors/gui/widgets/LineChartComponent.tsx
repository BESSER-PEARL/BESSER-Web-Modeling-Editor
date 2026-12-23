import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AXIS_COLOR, GRID_COLOR, TOOLTIP_THEME } from './chartTheme';

interface SeriesItem {
  name: string;
  color?: string;
  data: Array<{ name: string; value: number }>;
}

interface LineChartComponentProps {
  color?: string;
  title?: string;
  data?: Array<{ name: string; value: number }>;
  showGrid?: boolean;
  showLegend?: boolean;
  showTooltip?: boolean;
  lineWidth?: number;
  curveType?: 'linear' | 'monotone' | 'step' | 'stepBefore' | 'stepAfter';
  animate?: boolean;
  series?: SeriesItem[];
}


// Use the same default data as BarChart for consistency
const defaultData = [
  { name: 'Category A', value: 40 },
  { name: 'Category B', value: 65 },
  { name: 'Category C', value: 85 },
  { name: 'Category D', value: 55 },
  { name: 'Category E', value: 75 },
];

const defaultSeries: SeriesItem[] = [
  {
    name: 'Series 1',
    color: '#4CAF50',
    data: defaultData,
  },
];


export const LineChartComponent: React.FC<LineChartComponentProps> = ({
  color = '#4CAF50',
  title = 'Line Chart Title',
  data = defaultData,
  showGrid = true,
  showLegend = true,
  showTooltip = true,
  lineWidth = 2,
  curveType = 'monotone',
  animate = true,
  series,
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

  // If series prop is provided, use it. If it's an empty array, show "No data available". If undefined, use defaultSeries.
  const chartSeries: SeriesItem[] = useMemo(() => {
    if (Array.isArray(series)) {
      return series.length > 0 ? series : [];
    }
    return defaultSeries;
  }, [series]);

  // Memoize expensive data transformations to avoid recomputation on every render
  const { mergedData, allNames } = useMemo(() => {
    const names = Array.from(
      new Set(chartSeries.flatMap(s => s.data.map(d => d.name)))
    );
    const data = names.map(name => {
      const entry: any = { name };
      chartSeries.forEach((s, idx) => {
        const found = s.data.find(d => d.name === name);
        entry[`value${idx}`] = found ? found.value : null;
      });
      return entry;
    });
    return { mergedData: data, allNames: names };
  }, [chartSeries]);

  const isEmpty = !chartSeries || chartSeries.length === 0 || allNames.length === 0;

  if (!Recharts) {
    return (
      <div style={{ width: '100%', height: 400, display: 'flex', justifyContent: 'center', alignItems: 'center', color: '#888' }}>
        {t('editors.charts.loadingChart')}
      </div>
    );
  }

  const { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } = Recharts;

  return (
    <div style={{ width: '100%', height: 400, marginBottom: 20 }}>
      {title && <h3 style={{ textAlign: 'center', marginBottom: 10 }}>{title}</h3>}
      {isEmpty ? (
        <div style={{ textAlign: 'center', paddingTop: 160, color: '#888' }}>{t('editors.charts.noDataAvailable')}</div>
      ) : (
        <ResponsiveContainer width="100%" height={360}>
          <LineChart data={mergedData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
            {showGrid && <CartesianGrid strokeDasharray="3 3" stroke={GRID_COLOR} />}
            <XAxis dataKey="name" stroke={AXIS_COLOR} />
            <YAxis stroke={AXIS_COLOR} />
            {showTooltip && <Tooltip {...TOOLTIP_THEME} />}
            {showLegend && <Legend verticalAlign="top" />}
            {chartSeries.map((s, idx) => (
              <Line
                key={s.name || idx}
                type={curveType}
                dataKey={`value${idx}`}
                stroke={s.color || color}
                strokeWidth={lineWidth}
                dot={{ fill: s.color || color, r: 5 }}
                activeDot={{ r: 7 }}
                name={s.name || `Series ${idx + 1}`}
                isAnimationActive={animate}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
};
