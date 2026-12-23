import React from 'react';
import { PreviewCaption } from './PreviewCaption';

interface MetricCardComponentProps {
  'metric-title'?: string;
  'value-color'?: string;
  'value-size'?: number;
  format?: 'number' | 'currency' | 'percentage' | 'time';
  currency?: string;
  // Null: not connected to data
  value?: number | null;
  caption?: string;
}

// The same text as the generated app writes
const formatValue = (value: number, format: string, currency: string): string => {
  switch (format) {
    case 'currency':
      return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value);
    case 'percentage':
      return `${value.toFixed(2)}%`;
    case 'time':
      const hours = Math.floor(value / 60);
      const minutes = Math.round(value % 60);
      return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
    case 'number':
    default:
      return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
};

export const MetricCardComponent: React.FC<MetricCardComponentProps> = ({
  'metric-title': metricTitle = 'Metric Title',
  'value-color': valueColor = 'var(--ds-text, #2c3e50)',
  'value-size': valueSize = 32,
  format = 'number',
  currency = 'USD',
  value = null,
  caption = '',
}) => {
  return (
    <div
      className="metric-card-container"
      style={{
        position: 'relative',
        background: 'var(--ds-surface, white)',
        padding: '25px',
        borderRadius: 'var(--ds-radius, 10px)',
        boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
        fontFamily: 'var(--ds-font, Arial, sans-serif)',
        minHeight: '140px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      {/* Metric Title */}
      <div
        style={{
          color: 'var(--ds-muted, #666)',
          fontSize: '14px',
          marginBottom: '8px',
          fontWeight: '500',
        }}
      >
        {metricTitle}
      </div>

      {/* Metric Value */}
      <div
        style={{
          fontSize: `${valueSize}px`,
          fontWeight: 'bold',
          color: valueColor,
          marginBottom: '8px',
          wordBreak: 'break-word',
        }}
      >
        {value === null ? '–' : formatValue(value, format, currency)}
      </div>

      <PreviewCaption text={caption} />
    </div>
  );
};
