/**
 * The run card shows the agent's checklist, collapsed to a count ("Checklist: 1 of 3 done") and
 * expandable to the items with their state. A dropped item was not asked for: listed, not counted.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ChatMessage } from '../chat-message';
import type { SpecDrivenMessageState } from '@/main/features/spec-driven/types';

afterEach(cleanup);

const CHECKLIST: SpecDrivenMessageState['checklist'] = [
  { id: 1, text: 'Restyle the order list.', state: 'done' },
  { id: 2, text: 'Add a footer with the address.', state: 'blocked' },
  { id: 3, text: 'Apply the card layout to the detail page.', state: 'open' },
  { id: 4, text: 'Add a sitemap.', state: 'dropped' },
];

const card = (overrides: Partial<SpecDrivenMessageState> = {}): SpecDrivenMessageState => ({
  runId: 'f'.repeat(32),
  phases: [{ phase: 'customize', label: 'Customising output', message: '', toolCalls: [] }],
  warnings: [],
  text: '',
  status: 'running',
  checklist: CHECKLIST,
  ...overrides,
});

const renderCard = (specDriven: SpecDrivenMessageState) =>
  render(<ChatMessage id="m1" role="assistant" content="" specDriven={specDriven} isStreaming={false} />);

describe('the run card checklist', () => {
  it('is collapsed to a count of the items asked for, with the blocked ones named', () => {
    renderCard(card());
    const toggle = screen.getByRole('button', { name: /Checklist: 1 of 3 done/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('1 blocked');
    expect(screen.queryByText('Restyle the order list.')).toBeNull();
  });

  it('expands to every item with its state', () => {
    renderCard(card());
    const toggle = screen.getByRole('button', { name: /Checklist: 1 of 3 done/ });
    fireEvent.click(toggle);
    const list = toggle.parentElement!.querySelector('ul')!;
    const items = within(list).getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toEqual([
      'Done: Restyle the order list.',
      'Blocked: Add a footer with the address.',
      'Open: Apply the card layout to the detail page.',
      'Dropped, not asked for: Add a sitemap.',
    ]);
  });

  it('stays on the finished card', () => {
    renderCard(card({ status: 'done', fileName: 'app.zip', isZip: true }));
    expect(screen.getByRole('button', { name: /Checklist: 1 of 3 done/ })).toBeTruthy();
  });

  it('is absent when the backend sent none', () => {
    renderCard(card({ checklist: undefined }));
    expect(screen.queryByRole('button', { name: /Checklist/ })).toBeNull();
  });
});
