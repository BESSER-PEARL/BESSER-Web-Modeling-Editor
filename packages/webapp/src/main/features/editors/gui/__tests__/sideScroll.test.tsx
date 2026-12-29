/** A table wider than the page says that it has more columns; one that fits says nothing. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TableComponent } from '../widgets/TableComponent';

let resized: () => void;
let contentWidth = 0;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(478);
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(() => contentWidth);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shows the hint while columns are out of sight, and lets the keyboard reach them', () => {
  render(<TableComponent columns={[{ label: 'Title' }, { label: 'Authors' }]} />);
  const box = screen.getByRole('table').parentElement!;

  contentWidth = 688;
  act(() => resized());
  expect(screen.getByText(/Scroll sideways to see all columns/)).toBeInTheDocument();
  expect(box).toHaveAttribute('tabindex', '0');

  contentWidth = 478;
  act(() => resized());
  expect(screen.queryByText(/Scroll sideways/)).not.toBeInTheDocument();
  expect(box).not.toHaveAttribute('tabindex');
});

it('hides the hint at the last column, and shows it again on the way back', () => {
  render(<TableComponent columns={[{ label: 'Title' }, { label: 'Authors' }]} />);
  const box = screen.getByRole('table').parentElement!;
  contentWidth = 688;
  act(() => resized());
  const hint = screen.getByText(/Scroll sideways to see all columns/);
  expect(hint).toBeVisible();

  fireEvent.scroll(box, { target: { scrollLeft: 210 } });
  expect(hint).not.toBeVisible();
  expect(box).toHaveAttribute('tabindex', '0');

  fireEvent.scroll(box, { target: { scrollLeft: 100 } });
  expect(hint).toBeVisible();
});
