/**
 * An element of an opened project such as `<img src=x onerror=...>` ran its script on the GUI canvas, which
 * can read the editor's storage. jsdom enforces no policy, so this checks what each editor hands to GrapesJS.
 */
import React from 'react';
import { render, waitFor } from '@testing-library/react';
import grapesjs from 'grapesjs';
import { Provider } from 'react-redux';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { store } from '../../../../app/store/store';
// eslint-disable-next-line no-restricted-imports -- the feature exports only its panel, which lazy-loads this editor
import { AgentGUIEditor } from '../../../agent-components/AgentGUIEditor';
import { GraphicalUIEditor } from '../GraphicalUIEditor';

afterEach(() => vi.restoreAllMocks());

describe('script on the GUI canvas', () => {
  it.each([
    ['GUI editor', <GraphicalUIEditor />],
    ['agent GUI editor', <AgentGUIEditor initialData={null as never} onSave={vi.fn()} onCancel={vi.fn()} />],
  ])('is refused by the canvas document of the %s', async (_name, editor) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const init = vi.spyOn(grapesjs, 'init').mockImplementation(() => { throw new Error('config captured'); });

    render(<Provider store={store}>{editor}</Provider>);
    await waitFor(() => expect(init).toHaveBeenCalled());

    const config = init.mock.calls[0][0]!;
    // GrapesJS empties the head of the canvas document, so a <style> there would be lost
    expect(config.canvasCss).toContain('details::details-content { content-visibility: visible;');
    const canvas = config.canvas as { frameContent?: string };
    const frame = new DOMParser().parseFromString(canvas.frameContent ?? '', 'text/html');
    expect(frame.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toBe("script-src 'none'");
    expect(frame.compatMode).toBe('CSS1Compat');
  });
});
