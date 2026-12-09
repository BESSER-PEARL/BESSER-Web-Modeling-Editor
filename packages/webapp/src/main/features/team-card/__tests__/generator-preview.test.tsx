import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createDefaultProject } from '../../../shared/types/project';
import { workspaceReducer } from '../../../app/store/workspaceSlice';
import { apiClient } from '../../../shared/api/api-client';
import { TeamCardPage } from '../TeamCardPage';

const editor = vi.hoisted(() => ({ subscribe: vi.fn(() => 1) }));
vi.mock('@besser/wme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@besser/wme')>();
  return { ...actual, ApollonEditor: class {
    nextRender = Promise.resolve();
    model: any = { elements: { g: { id: 'g', type: 'UserModelName', className: 'Group', attributes: ['n'] }, n: { id: 'n', name: 'name = Developers' } }, relationships: {} };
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
      fireEvent.click(screen.getByRole('button', { name: 'Preview card' }));
      expect(await screen.findByRole('heading', { name: 'Teams summary' })).toBeInTheDocument();
      expect(screen.getByRole('cell', { name: 'Developers' })).toBeInTheDocument();
      expect(post).toHaveBeenCalledWith('/generate-team-card', expect.objectContaining({ teamCard: expect.objectContaining({ groups: [expect.objectContaining({ name: 'Developers' })] }) }));
      fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
      expect(screen.getByText(/"name": "Developers"/)).toBeInTheDocument();
    } finally { post.mockRestore(); }
  });
});
