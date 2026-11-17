import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface PieDataItem {
  name: string;
  value: number;
  color?: string;
}

interface SeriesItem {
  name: string;
  color?: string;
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

const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042'];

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
    return () => {
      cancelled = true;
    };
  }, []);

  // Memoize chart data derivation and color assignment to avoid recomputation on every render
  const chartData = useMemo(() => {
    let items: PieDataItem[] = data as PieDataItem[];
    if (Array.isArray(series)) {
      items = series.length > 0 ? (series[0].data as PieDataItem[]) : [];
    }
    // Ensure every data item has a color property (for palette changes)
    return items.map((item, idx) => ({
      ...item,
      color: item.color || COLORS[idx % COLORS.length],
    }));
  }, [data, series]);

  const isEmpty = !chartData || chartData.length === 0;

  if (!Recharts) {
    return (
      <div
        style={{
          width: '100%',
          height: 400,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          color: '#888',
        }}
      >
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
              label={
                showLabels
                  ? (entry: any) => {
                      const percent = entry.percent;
                      return labelPosition === 'inside'
                        ? `${(percent * 100).toFixed(0)}%`
                        : `${entry.name}: ${(percent * 100).toFixed(0)}%`;
                    }
                  : undefined
              }
              outerRadius={100}
              fill="#8884d8"
              dataKey="value"
              paddingAngle={paddingAngle}
            >
              {(chartData as PieDataItem[]).map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color || COLORS[index % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip />
            {showLegend && (
              <Legend
                verticalAlign={legendPosition === 'top' || legendPosition === 'bottom' ? legendPosition : 'middle'}
                align={legendPosition === 'left' || legendPosition === 'right' ? legendPosition : 'center'}
              />
            )}
          </PieChart>
        </ResponsiveContainer>
      )}
    </div>
  );
};
