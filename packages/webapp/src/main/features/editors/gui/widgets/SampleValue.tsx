import React from 'react';
import { readableLabel } from '../../../../shared/utils/displayNames';

export interface SampleColumn {
  label: string;
  /** Type of the attribute it shows, and its values when that is an enumeration. */
  type?: string;
  options?: string[];
  format?: string;
}

// The same as in the generated app (FieldValue.tsx in BESSER)
const BADGE_COLORS = [
  ['#dbeafe', '#1e40af'], ['#dcfce7', '#166534'], ['#fef3c7', '#92400e'],
  ['#fce7f3', '#9d174d'], ['#ede9fe', '#5b21b6'], ['#e2e8f0', '#334155'],
];

const Badge: React.FC<{ place: number; children: React.ReactNode }> = ({ place, children }) => {
  const [background, color] = BADGE_COLORS[place % BADGE_COLORS.length];
  return (
    <span style={{ display: 'inline-block', padding: '2px 10px', borderRadius: '9999px', fontSize: '0.9em', fontWeight: 600, background, color }}>
      {children}
    </span>
  );
};

/** A made-up value of an attribute, as text. */
export function sampleText({ label, type = 'str', options, format }: SampleColumn, index: number, currency = 'USD'): string {
  if (options?.length) return readableLabel(options[index % options.length]);
  const amount = 12.5 * (index + 1);
  switch (type.toLowerCase()) {
    case 'bool': case 'boolean': return index % 2 === 0 ? 'Yes' : 'No';
    case 'date': return `Jan ${index + 5}, 2026`;
    case 'datetime': return `Jan ${index + 5}, 2026, 10:30 AM`;
    case 'time': return `10:3${index % 10}`;
    case 'int': case 'float': case 'double': case 'number': case 'decimal': case 'long': case 'short':
      if (format === 'currency') return amount.toLocaleString('en-US', { style: 'currency', currency });
      if (format === 'percent') return `${10 * (index + 1)}%`;
      return type.toLowerCase() === 'int' ? String(10 * (index + 1)) : String(amount);
    default: return `${label} ${index + 1}`;
  }
}

/** A made-up value in the format of its column, as the generated app shows a real one. */
export const SampleValue: React.FC<{ column: SampleColumn; index: number; currency?: string }> = ({ column, index, currency }) => {
  const text = sampleText(column, index, currency);
  if (column.format === 'badge') {
    const place = /^bool/i.test(column.type ?? '') ? (text === 'Yes' ? 1 : 5) : index % (column.options?.length || BADGE_COLORS.length);
    return <Badge place={place}>{text}</Badge>;
  }
  if (column.format === 'link') return <span style={{ color: 'var(--ds-primary, #2563eb)', textDecoration: 'underline' }}>{text}</span>;
  if (column.format === 'image') {
    return <span aria-label={text} role="img" style={{ display: 'inline-block', width: 60, height: 40, borderRadius: 4, background: '#cbd5e1' }} />;
  }
  return <>{text}</>;
};
