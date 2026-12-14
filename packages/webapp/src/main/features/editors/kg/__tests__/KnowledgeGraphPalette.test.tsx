/* @vitest-environment jsdom */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { KnowledgeGraphPalette } from '../KnowledgeGraphPalette';

// BESSER-PEARL/BESSER#915: the labelled "Add relation" button of the old top toolbar became an
// unlabelled link icon in the controls bar, and users could not find it. The palette carries it
// again, labelled, between the node types and the node list.
describe('KnowledgeGraphPalette: Add relation', () => {
  it('shows a labelled Add relation toggle that turns relation mode on', () => {
    const onConnectModeChange = vi.fn();
    render(<KnowledgeGraphPalette connectMode="off" onConnectModeChange={onConnectModeChange} />);

    const button = screen.getByRole('button', { name: 'Add relation' });
    expect(button).toHaveTextContent('Add relation');
    expect(button).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(button);
    expect(onConnectModeChange).toHaveBeenCalledWith('connect');
  });

  it('shows the mode as pressed while it is on, and turns it off on a second click', () => {
    const onConnectModeChange = vi.fn();
    render(<KnowledgeGraphPalette connectMode="connect" onConnectModeChange={onConnectModeChange} />);

    const button = screen.getByRole('button', { name: 'Add relation' });
    expect(button).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(button);
    expect(onConnectModeChange).toHaveBeenCalledWith('off');
  });

  it('sits after the node types', () => {
    render(<KnowledgeGraphPalette connectMode="off" onConnectModeChange={vi.fn()} />);

    const lastNodeType = screen.getByText('Property Constraint');
    const button = screen.getByRole('button', { name: 'Add relation' });
    expect(lastNodeType.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
