/** One undo takes back all pages that were added together, also when they are many. */
import React from 'react';
import { render, waitFor } from '@testing-library/react';
import grapesjs from 'grapesjs';
import { Provider } from 'react-redux';
import { expect, it, vi } from 'vitest';

import { store } from '../../../../app/store/store';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { registerTableComponent } from '../component-registrars/registerTableComponent';
import { getTableConfig } from '../configs/tableConfig';
import { GraphicalUIEditor } from '../GraphicalUIEditor';
import { addMissingPages } from '../screenAdditions';
import { setProjectWithClasses, type AssociationSpec } from './projectWithClasses';

/** What the page editor starts GrapesJS with. */
async function configOfPageEditor() {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const init = vi.spyOn(grapesjs, 'init').mockImplementation(() => { throw new Error('config captured'); });
  render(<Provider store={store}><GraphicalUIEditor /></Provider>);
  await waitFor(() => expect(init).toHaveBeenCalled());
  const config = init.mock.calls[0][0]!;
  vi.restoreAllMocks();
  return config;
}

/** Undo takes back what happened since the last pause. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

it('takes back the pages of 30 classes, and the menu beside them, with one undo', async () => {
  const { undoManager } = await configOfPageEditor();
  // Each class has links to the next two: a link takes undo steps too, so fewer classes pass the 500 GrapesJS keeps by itself
  const indexes = Array.from({ length: 30 }, (_, index) => index);
  setProjectWithClasses(
    Object.fromEntries(indexes.map((index) => [`Kind${index}`, { attributes: [['code', 'str']] }])),
    indexes.flatMap((index) => [1, 2].map((step): AssociationSpec => (
      [[`Kind${index}`, `from${index}`, '1'], [`Kind${(index + step) % 30}`, `next${step}`, '0..*']]))),
  );
  const editor = grapesjs.init({ headless: true, storageManager: false, undoManager });
  vi.spyOn(editor, 'refresh').mockImplementation(() => editor);
  registerButtonComponent(editor);
  registerTableComponent(editor, getTableConfig());
  const table = { type: 'table', attributes: { 'data-source': 'Kind0' } };
  editor.loadProjectData({ pages: [{ id: 'home', name: 'Home', frames: [{ component: { type: 'wrapper', components: [table] } }] }] });
  editor.UndoManager.clear();
  await pause();
  const pages = () => JSON.parse(JSON.stringify(editor.getProjectData())).pages;
  const before = pages();

  await addMissingPages(editor);
  expect(pages()).toHaveLength(59);
  await pause();
  editor.UndoManager.undo();
  expect(pages()).toEqual(before);
  expect(editor.UndoManager.getStack().length).toBeGreaterThan(500);
  editor.destroy();
}, 30_000);
