/**
 * Text of an opened project shown in the GUI editor's own panels and dialogs. A page route such as
 * `/book<img src=x onerror=...>` was inserted as HTML, so opening someone's project file ran its script.
 */
import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import i18n from '../../../../shared/i18n';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { GlobalConfirmProvider } from '../../../../shared/services/confirm/GlobalConfirmProvider';
import { validateDiagram } from '../../../../shared/services/validation/validateDiagram';
import { autoGenerateGUIFromClassDiagram } from '../GraphicalUIEditor';
import { setupPageSystem } from '../setup/setupPageSystem';

vi.mock('../../../../shared/services/validation/validateDiagram', () => ({ validateDiagram: vi.fn() }));

const PAYLOAD = '<img src=x onerror="window.__ran=1">';
let editor: Editor;

beforeEach(() => {
  document.body.innerHTML = '<div id="gjs-pages-list"></div>';
  editor = grapesjs.init({ headless: true, storageManager: false });
});
afterEach(() => {
  cleanup();
  editor.destroy();
  document.body.innerHTML = '';
});

const pagesList = async () => {
  editor.trigger('page:update');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  return document.getElementById('gjs-pages-list')!;
};

describe('project text in the GUI editor', () => {
  it('shows the name and the address of a page as text', async () => {
    setupPageSystem(editor);
    editor.Pages.add({ id: 'book', name: `Book${PAYLOAD}` })!.set('route_path' as never, `/book${PAYLOAD}` as never);

    const list = await pagesList();

    expect(list.querySelector('img')).toBeNull();
    expect(list.textContent).toContain(`Book${PAYLOAD}`);
  });

  it('shows the name of a page that cannot be rendered as text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setupPageSystem(editor);
    const page = editor.Pages.add({ id: 'broken', name: PAYLOAD })!;
    page.getId = () => { throw new Error('broken page'); };

    const list = await pagesList();

    expect(list.querySelector('img')).toBeNull();
    expect(list.textContent).toContain(PAYLOAD);
  });

  it('shows a validation error that quotes a class name as text', async () => {
    const project = createDefaultProject('Shop', '', 'Ada');
    ProjectStorageRepository.saveProject(project);
    vi.mocked(validateDiagram).mockResolvedValue({ isValid: false, errors: [`Class '${PAYLOAD}' is invalid`] } as never);
    render(createElement(GlobalConfirmProvider));

    await act(() => expect(autoGenerateGUIFromClassDiagram(editor)).rejects.toThrow());

    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('img')).toBeNull();
    expect(dialog.textContent).toContain(PAYLOAD);
  });
});

// The dialog said "Errors were found in your class diagram" when the server could not be reached.
it('does not blame the class diagram when the check could not run', async () => {
  ProjectStorageRepository.saveProject(createDefaultProject('Shop', '', 'Ada'));
  const failure = new TypeError('Failed to fetch');
  vi.mocked(validateDiagram).mockResolvedValue({ isValid: false, errors: [failure.message], checkFailed: true, failure });
  const open = vi.fn();
  vi.spyOn(editor, 'Modal', 'get').mockReturnValue({ setTitle: vi.fn(), setContent: vi.fn(), open, close: vi.fn() } as never);

  await expect(autoGenerateGUIFromClassDiagram(editor)).rejects.toThrow(i18n.t('errors.network.unreachable'));
  expect(open).not.toHaveBeenCalled();
});
