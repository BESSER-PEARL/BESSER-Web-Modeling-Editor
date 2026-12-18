import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createDefaultProject } from '../../../shared/types/project';
import { workspaceReducer } from '../../../app/store/workspaceSlice';
import { apiClient } from '../../../shared/api/api-client';
import { TeamCardPage } from '../TeamCardPage';

const editor = vi.hoisted(() => ({ subscribe: vi.fn(() => 1), construct: vi.fn() }));
vi.mock('@besser/wme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@besser/wme')>();
  return { ...actual, ApollonEditor: class {
    constructor(_container: unknown, options: unknown) { editor.construct(options); }
    nextRender = Promise.resolve();
    model: any = { elements: {
      g: { id: 'g', type: 'UserModelName', className: 'Group', attributes: ['n'] }, n: { id: 'n', name: 'name = Developers' },
      d: { id: 'd', type: 'UserModelName', className: 'Disability', attributes: ['dv', 'da'] },
      dv: { id: 'dv', name: 'name = hearing impairment' }, da: { id: 'da', name: 'affects = hearing' },
      p: { id: 'p', type: 'UserModelName', className: 'Participant', attributes: ['pn', 'pr'] },
      pn: { id: 'pn', name: 'label = Alex' }, pr: { id: 'pr', name: 'roles = developer' },
    }, relationships: {
      disability: { source: { element: 'g' }, target: { element: 'd' } },
      participant: { source: { element: 'g' }, target: { element: 'p' } },
    } };
    subscribeToModelChange = editor.subscribe;
    unsubscribeFromModelChange() {}
    destroy() {}
  } };
});

describe('Team Card generator preview', () => {
  it('generates the current canvas and displays both the rendered card and JSON', async () => {
    const project = createDefaultProject('Example', '', 'owner');
    const store = configureStore({ reducer: { workspace: workspaceReducer }, preloadedState: { workspace: { ...workspaceReducer(undefined, { type: 'init' }), project } } });
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ document: { groups: [{ name: 'Developers' }] }, markdown: '## Teams summary\n\n| Name | Type |\n| --- | --- |\n| Developers | development |' });
    try {
      render(<Provider store={store}><TeamCardPage /></Provider>);
      await waitFor(() => expect(editor.subscribe).toHaveBeenCalled());
      expect(editor.construct).toHaveBeenCalledWith(expect.objectContaining({ enablePersonalization: false }));
      fireEvent.click(screen.getByRole('button', { name: 'Preview card' }));
      expect(await screen.findByRole('heading', { name: 'Teams summary' })).toBeInTheDocument();
      expect(screen.getByRole('cell', { name: 'Developers' })).toBeInTheDocument();
      const summary = screen.getByRole('table');
      expect(within(summary).getByRole('columnheader', { name: 'Disabilities' })).toBeInTheDocument();
      expect(within(summary).getByRole('columnheader', { name: 'Culture' })).toBeInTheDocument();
      expect(within(summary).getByRole('cell', { name: 'hearing impairment' })).toBeInTheDocument();
      expect(summary).not.toHaveTextContent('affects');
      expect(summary).not.toHaveTextContent('Participant: Alex');
      expect(post).toHaveBeenCalledWith('/generate-team-card', expect.objectContaining({ teamCard: expect.objectContaining({ groups: [expect.objectContaining({ name: 'Developers' })] }) }));
      fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
      expect(screen.getByText(/"name": "Developers"/)).toBeInTheDocument();
    } finally { post.mockRestore(); }
  });
});
