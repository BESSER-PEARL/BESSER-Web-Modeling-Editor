/**
 * An answer of the assistant in the open editor: what the user did meanwhile stays, and an undo asks before it takes
 * away what the user did later.
 */
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAssistantGui, type LoadedGui } from '../GraphicalUIEditor';
import { setGlobalConfirmHandler } from '../../../../shared/services/confirm/globalConfirm';

const page = (id: string, ...texts: string[]) => ({
  id, name: id,
  frames: [{ component: { type: 'wrapper', components: texts.map((content) => ({ tagName: 'p', type: 'text', content })) } }],
});
const gui = (...pages: ReturnType<typeof page>[]) => ({ pages, styles: [], assets: [], symbols: [], version: '1' }) as any;
const sent = gui(page('Books', 'Our books'), page('Orders', 'All orders'));

describe('loadAssistantGui', () => {
  let editor: Editor;
  let loaded: LoadedGui;
  const ask = vi.fn();
  const load = (request: object) => loadAssistantGui(editor, request as never, loaded);
  const texts = () =>
    Object.fromEntries(editor.Pages.getAll().map((p) => [p.getId(), p.getMainComponent().components().map((c: any) => c.get('content'))]));
  const type = (id: string, text: string) => editor.Pages.get(id)!.getMainComponent().append({ tagName: 'p', type: 'text', content: text });

  beforeEach(async () => {
    editor = grapesjs.init({ headless: true, storageManager: false });
    editor.getModel().set('ready', true); // a headless editor never says so
    loaded = {};
    ask.mockReset();
    setGlobalConfirmHandler(ask);
    await load({ model: sent });
    editor.Pages.select('Orders');
  });
  afterEach(() => {
    setGlobalConfirmHandler(null);
    editor.destroy();
  });

  it('keeps a page the user edited meanwhile, and the open page', async () => {
    type('Books', 'Typed while waiting');
    const result = await load({ model: gui(page('Books', 'Our books'), page('Orders', 'Latest orders')), base: sent, changedPages: ['Orders'] });
    expect(texts()).toEqual({ Books: ['Our books', 'Typed while waiting'], Orders: ['Latest orders'] });
    expect(editor.Pages.getSelected()!.getId()).toBe('Orders');
    expect(result.undo).toBeDefined();
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks about a page both changed', async () => {
    type('Orders', 'Mine');
    ask.mockResolvedValue(false);
    const result = await load({ model: gui(page('Books', 'Our books'), page('Orders', 'Latest orders')), base: sent, changedPages: ['Orders'] });
    expect(ask.mock.calls[0][0]).toMatchObject({ title: 'You changed this page too', cancelLabel: 'Keep mine' });
    expect(texts().Orders).toEqual(['All orders', 'Mine']);
    expect(result).toEqual({ ok: true, keptPages: ['Orders'] });
  });

  it('opens a page it added', async () => {
    await load({ model: gui(...sent.pages, page('Reviews', 'New')), base: sent, changedPages: ['Books', 'Orders', 'Reviews'] });
    expect(editor.Pages.getSelected()!.getId()).toBe('Reviews');
  });

  it('undoes two edits one after the other without a question', async () => {
    const one = gui(page('Books', 'Our books'), page('Orders', 'Latest orders'));
    const first = (await load({ model: one, base: sent, changedPages: ['Orders'] })).undo!;
    const base = editor.getProjectData() as any;
    const second = (await load({ model: gui(page('Books', 'Our books'), page('Orders', 'Newest orders')), base, changedPages: ['Orders'] })).undo!;
    await load({ ...second, source: 'user' });
    expect(texts().Orders).toEqual(['Latest orders']);
    await load({ ...first, source: 'user' });
    expect(texts().Orders).toEqual(['All orders']);
    expect(ask).not.toHaveBeenCalled();
  });

  it('does not take the copy the editor makes of a page for a change of the user', async () => {
    const undo = (await load({ model: gui(page('Books', 'New books'), page('Orders', 'All orders')), base: sent, changedPages: ['Books'] })).undo!;
    editor.Pages.get('Books')!.set('besserBaseSnapshot' as never, '{"components":[]}' as never);
    await load({ ...undo, source: 'user' });
    expect(texts().Books).toEqual(['Our books']);
    expect(ask).not.toHaveBeenCalled();
  });

  it('takes a second answer to the same request without a question', async () => {
    const one = gui(page('Books', 'Our books'), page('Orders', 'Latest orders'));
    await load({ model: one, base: sent, changedPages: ['Orders'] });
    await load({ model: gui(page('Books', 'Our books'), page('Orders', 'Newest orders')), base: one, changedPages: ['Orders'] });
    expect(texts().Orders).toEqual(['Newest orders']);
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks before an undo takes away what the user did later, and leaves the page when told to', async () => {
    const both = gui(page('Books', 'New books'), page('Orders', 'Latest orders'));
    const undo = (await load({ model: both, base: sent, changedPages: ['Books', 'Orders'] })).undo!;
    type('Orders', 'Mine');
    ask.mockResolvedValueOnce(false);
    const left = await load({ ...undo, source: 'user' });
    expect(ask.mock.calls[0][0]).toMatchObject({
      title: 'You changed this after the assistant', confirmLabel: 'Undo anyway', cancelLabel: 'Leave it as it is',
    });
    expect(ask.mock.calls[0][0].description).toContain('You changed Orders after');
    expect(left.keptPages).toEqual(['Orders']);
    expect(texts()).toEqual({ Books: ['Our books'], Orders: ['Latest orders', 'Mine'] });

    ask.mockResolvedValueOnce(true);
    const again = await load({ ...undo, source: 'user' });
    expect(ask.mock.calls[1][0].description).toContain('You changed Orders after');
    expect(again.keptPages).toEqual([]);
    expect(texts()).toEqual({ Books: ['Our books'], Orders: ['All orders'] });
  });
});
