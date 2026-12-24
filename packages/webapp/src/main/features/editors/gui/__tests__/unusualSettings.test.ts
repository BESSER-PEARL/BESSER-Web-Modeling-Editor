/**
 * What a project can hold in its settings: text a person typed when a filter was free text, what the assistant or an older
 * version wrote, a file cut short. None of it may keep the GUI from opening, or turn an edit of the assistant into an error.
 */
import type { Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAssistantGui } from '../GraphicalUIEditor';
import * as diagramHelpers from '../diagram-helpers';
import { switchVariant } from '../setup/setupPageSystem';
import { checkGuiModel } from '../utils/checkGuiModel';
import { setProjectWithClasses } from './projectWithClasses';
import { headlessEditor } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor;
beforeEach(() => {
  setProjectWithClasses({ Book: { attributes: [['price', 'int'], ['title', 'str']] } });
  editor = headlessEditor();
  editor.getModel().set('ready', true); // a headless editor never says so
});
afterEach(() => {
  editor.destroy();
  vi.restoreAllMocks();
});

const gui = (component: object, page: object = {}) => ({
  pages: [{ id: 'p', name: 'Books', ...page, frames: [{ component: { type: 'wrapper', components: [component] } }] }],
  styles: [], assets: [], symbols: [], version: '1',
}) as any;
/** The attributes of the only component of the page, once the editor has loaded it and looked for lost names. */
async function opened(component: object, page?: object): Promise<Record<string, any>> {
  const { ok, undo } = await loadAssistantGui(editor, { model: gui(component, page) } as never, {});
  expect([ok, Boolean(undo)]).toEqual([true, true]);
  checkGuiModel(editor.getProjectData());
  return editor.getWrapper()!.components().models[0].getAttributes();
}

describe('a filter that rows cannot show', () => {
  const FILTERS = ['(price > 10)', 'price > 10 or price < 2', 'price = null', 'price >', '{', '[null]', "'"];

  it.each(FILTERS)('stays as it is on a table, a card list and a metric card: %s', async (filter) => {
    for (const type of ['table', 'card-list', 'metric-card']) {
      expect((await opened({ type, attributes: { 'data-source': 'Book', filter } })).filter).toBe(filter);
    }
  });

  it.each(FILTERS)('stays as it is on a series: %s', async (filter) => {
    const { series } = await opened({ type: 'bar-chart', attributes: { series: JSON.stringify([{ name: 'S', 'data-source': 'Book', filter }]) } });
    expect(JSON.parse(series)[0].filter).toBe(filter);
  });
});

describe('a list that is not complete', () => {
  it.each(['columns', 'fields'])('opens without its empty entries: %s', async (setting) => {
    const type = setting === 'columns' ? 'table' : 'record-details';
    const stored = [null, { fieldId: 'Book.price' }];
    for (const value of [stored, JSON.stringify(stored)]) {
      expect((await opened({ type, attributes: { 'data-source': 'Book', [setting]: value } }))[setting])
        .toEqual([{ field: 'price', fieldId: 'Book.price' }]);
    }
  });

  it('keeps a formula that is a number', async () => {
    const { columns } = await opened({ type: 'table', attributes: { 'data-source': 'Book', columns: [{ label: 'Five', columnType: 'expression', expression: 5 }] } });
    expect(columns[0].expression).toBe(5);
  });

  it('opens a chart with an empty series', async () => {
    await opened({ type: 'bar-chart', attributes: { series: '[null]' } });
  });

  it('opens a page with an empty version', async () => {
    await opened({ type: 'text', content: 'x' }, { besserPageVariants: '[null]' });
    switchVariant(editor, editor.Pages.get('p'), 'gone');
    await opened({ type: 'text', content: 'y' });
  });
});

describe('a setting of an input that is a number or true', () => {
  // Only a file changed by hand holds one. The label needed text, and the editor showed no page at all
  it.each([7, true])('is read as text: %s', async (name) => {
    const input = { type: 'gui-input-text', attributes: { 'data-field-name': name, 'data-placeholder': name } };
    const form = await opened({ type: 'gui-form', attributes: { 'data-source': 'Book' }, components: [input] });
    expect(form['data-source']).toBe('Book');
    const [shown] = editor.getWrapper()!.findType('gui-input-text');
    expect([shown.get('field-name'), shown.getAttributes()['data-field-name'], shown.get('placeholder')]).toEqual(Array(3).fill(String(name)));
    const stored = gui({ tagName: 'form', attributes: { 'data-source': 'Book' }, components: [input] });
    expect(checkGuiModel(stored).map(({ missing, name: lost }) => [missing, lost])).toEqual([['field', String(name)]]);
  });
});

describe('a step after loading that fails', () => {
  it('does not stop the load, nor Undo', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(diagramHelpers, 'getClassMetadata').mockImplementation(() => { throw new Error('broken'); });
    const component = { type: 'text', attributes: { 'data-source': 'Book', fields: [{ field: 'price' }] }, content: 'x' };
    const result = await loadAssistantGui(editor, { model: gui(component) } as never, {});
    expect(result.ok).toBe(true);
    expect(report).toHaveBeenCalled();
    // One component that cannot be read does not hide the problems of the others
    const model = gui(component);
    model.pages[0].frames[0].component.components.push({ type: 'table', attributes: { 'chart-title': 'Old', 'data-source': 'Gone' } });
    expect(checkGuiModel(model).map(({ widget }) => widget)).toEqual(['Old']);
    editor.getWrapper()!.append('<p>new</p>');
    expect(editor.UndoManager.hasUndo()).toBe(true);
  });
});
