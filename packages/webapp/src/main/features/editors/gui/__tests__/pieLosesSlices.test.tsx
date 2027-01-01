/** A pie on the canvas that goes from five sample slices to the three values of an enumeration. */
import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PieChartComponent } from '../widgets/PieChartComponent';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));
vi.mock('../widgets/ChartFrame', async (original) => ({
  ...(await original<typeof import('../widgets/ChartFrame')>()),
  useChartBox: () => ({ ref: { current: null }, width: 300, theme: { primary: '#2563eb', surface: '#ffffff' } }),
}));
// Recharts animates from the former slices: it asks for the labels of those that leave, by their former place
const label = { cx: 150, cy: 140, midAngle: 20, outerRadius: 100, percent: 0.2 };
vi.mock('../widgets/useRecharts', () => ({
  useRecharts: () => ({
    PieChart: ({ children }: { children: React.ReactNode }) => <svg>{children}</svg>,
    Pie: ({ label: draw }: { label: (slice: object) => React.ReactNode }) => (
      <g data-testid="labels">{[0, 1, 2, 3, 4].map((index) => <g key={index}>{draw({ ...label, index })}</g>)}</g>
    ),
    Cell: () => null,
    Tooltip: () => null,
  }),
}));

describe('a pie that loses slices', () => {
  it('stays on the canvas and labels the slices it has', () => {
    const series = [{ name: 'Tasks', data: ['Todo', 'Doing', 'Done'].map((name, index) => ({ name, value: index + 1 })) }];
    const { getByTestId } = render(<PieChartComponent series={series as never} title="Tasks by status" />);
    expect(getByTestId('labels').querySelectorAll('text')).toHaveLength(3);
  });
});
